import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  getSecondaryAuth,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type {
  ActiveGuardInfo,
  AppStatePayload,
  AuditCategory,
  AuditLog,
  AuthUser,
  Employee,
  Machine,
  OperatorInvite,
  OperatorRecord,
  PartRelease,
  PartReleaseItem,
  ScanMatch,
  UserRole,
  Visitor,
} from '../types';

export type SessionResolution =
  | { status: 'authorized'; user: AuthUser }
  | { status: 'unauthorized'; email: string; displayName: string }
  | { status: 'disabled'; email: string }
  | { status: 'unverified_email'; email: string };

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

function cleanCpf(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\D/g, '').slice(0, 11);
}

function makeDocId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function tsToIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return null;
}

function nextCode(prefix: string, existingCodes: string[], startAt: number): string {
  let maxNum = startAt - 1;
  const regex = new RegExp(`^${prefix}-(\\d+)$`);
  for (const code of existingCodes) {
    const match = code.match(regex);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${maxNum + 1}`;
}

export function nextNfNumber(existingParts: PartRelease[]): string {
  let maxNum = 0;
  for (const p of existingParts) {
    const match = p.nf.toUpperCase().match(/^NF[\s\-_:]*(\d[\d.]*)$/);
    if (match) {
      const n = Number(match[1].replace(/\./g, ''));
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const next = maxNum > 0 ? maxNum + 1 : 1001;
  const padded = String(next).padStart(6, '0');
  return `NF-${padded.slice(0, 3)}.${padded.slice(3)}`;
}

function parsePartItems(raw: unknown): PartReleaseItem[] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const cleaned: PartReleaseItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const descricao = cleanStr(e.descricao, 90);
      if (!descricao) continue;
      cleaned.push({
        categoria: cleanStr(e.categoria, 35) || 'Peça',
        codigo: cleanStr(e.codigo, 30) || undefined,
        descricao,
        quantidade: cleanStr(e.quantidade, 30) || '1 un',
      });
    }
    return cleaned.length > 0 ? cleaned : undefined;
  } catch {
    return undefined;
  }
}

function addAuditEntryToBatch(
  batch: ReturnType<typeof writeBatch>,
  categoria: AuditCategory,
  acao: string,
  alvo: string,
  detalhes: string,
  user: AuthUser
): void {
  const logId = makeDocId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    timestamp: serverTimestamp(),
    categoria,
    acao: cleanStr(acao, 100) || 'Operação',
    alvo: cleanStr(alvo, 160) || 'Sistema',
    detalhes: cleanStr(detalhes, 300),
    operadorId: user.id,
    operadorNome: cleanStr(user.nome, 100) || 'Operador',
    operadorRole: user.role,
  });
}

export async function resolveOperatorSession(fbUser: FirebaseUser): Promise<SessionResolution> {
  const rawEmail = (fbUser.email || '').trim().toLowerCase();

  const opPath = `operators/${fbUser.uid}`;
  let opSnap;
  try {
    opSnap = await getDoc(doc(db, 'operators', fbUser.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, opPath);
  }

  if (opSnap.exists()) {
    const data = opSnap.data();
    const role = data.role === 'admin' ? 'admin' : data.role === 'porteiro' ? 'porteiro' : null;
    if (data.ativo !== true || !role) {
      return { status: 'disabled', email: String(data.email || rawEmail) };
    }
    return {
      status: 'authorized',
      user: {
        id: fbUser.uid,
        nome: String(data.nome || fbUser.displayName || 'Operador'),
        email: String(data.email || rawEmail),
        cpf: String(data.cpf || ''),
        role,
      },
    };
  }

  // Self-provisioning (bootstrapped admin or Google invite) strictly requires verified email
  if (!rawEmail || !fbUser.emailVerified) {
    return { status: 'unverified_email', email: rawEmail };
  }

  const safeName =
    cleanStr(fbUser.displayName || rawEmail.split('@')[0] || 'Operador Sentinela', 100).length >= 2
      ? cleanStr(fbUser.displayName || rawEmail.split('@')[0] || 'Operador Sentinela', 100)
      : 'Operador Sentinela';

  // Bootstrapped Admin
  if (rawEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
    try {
      await setDoc(doc(db, 'operators', fbUser.uid), {
        uid: fbUser.uid,
        nome: safeName,
        email: rawEmail.slice(0, 160),
        cpf: '',
        role: 'admin',
        ativo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, opPath);
    }

    return {
      status: 'authorized',
      user: {
        id: fbUser.uid,
        nome: safeName,
        email: rawEmail,
        cpf: '',
        role: 'admin',
      },
    };
  }

  // Check operator_invites matching verified Google email
  const invitesPath = 'operator_invites';
  let inviteSnapList;
  try {
    const q = query(
      collection(db, invitesPath),
      where('email', '==', rawEmail),
      limit(1)
    );
    inviteSnapList = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, invitesPath);
  }

  if (!inviteSnapList.empty) {
    const inviteDoc = inviteSnapList.docs[0];
    const invite = inviteDoc.data();
    if (invite.ativo === true) {
      const assignedRole: UserRole = invite.role === 'admin' ? 'admin' : 'porteiro';
      const assignedNome =
        cleanStr(invite.nome || safeName, 100).length >= 2
          ? cleanStr(invite.nome || safeName, 100)
          : safeName;
      const assignedCpf = cleanCpf(invite.cpf || '');

      try {
        await setDoc(doc(db, 'operators', fbUser.uid), {
          uid: fbUser.uid,
          nome: assignedNome,
          email: rawEmail.slice(0, 160),
          cpf: assignedCpf,
          role: assignedRole,
          ativo: true,
          inviteId: inviteDoc.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, opPath);
      }

      return {
        status: 'authorized',
        user: {
          id: fbUser.uid,
          nome: assignedNome,
          email: rawEmail,
          cpf: assignedCpf,
          role: assignedRole,
        },
      };
    }
  }

  return {
    status: 'unauthorized',
    email: rawEmail,
    displayName: fbUser.displayName || rawEmail,
  };
}

export function subscribeAppState(
  user: AuthUser,
  onUpdate: (next: AppStatePayload) => void,
  onFatalError: (err: Error) => void
): () => void {
  const current: AppStatePayload = {
    activeGuard: null,
    companyBranding: {
      nome: 'Portaria',
      logoBase64: '',
    },
    employees: [],
    machines: [],
    parts: [],
    visitors: [],
    operators: [],
    invites: [],
    auditLogs: [],
    seeded: false,
    serverTime: new Date().toISOString(),
  };

  const emit = () => {
    onUpdate({
      ...current,
      serverTime: new Date().toISOString(),
    });
  };

  const unsubscribers: Array<() => void> = [];

  const handleSubError = (error: unknown, opType: OperationType, path: string) => {
    try {
      handleFirestoreError(error, opType, path);
    } catch (wrapped) {
      onFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  // 1. system/guarita
  unsubscribers.push(
    onSnapshot(
      doc(db, 'system', 'guarita'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          if (d.ativo && d.operatorId) {
            current.activeGuard = {
              operatorId: String(d.operatorId),
              nome: String(d.nome || ''),
              cpf: String(d.cpf || ''),
              turnoInicio: tsToIso(d.turnoInicio) || new Date().toISOString(),
            };
          } else {
            current.activeGuard = null;
          }
        } else {
          current.activeGuard = null;
        }
        emit();
      },
      (err) => handleSubError(err, OperationType.GET, 'system/guarita')
    )
  );

  // 2. system/seed_status
  unsubscribers.push(
    onSnapshot(
      doc(db, 'system', 'seed_status'),
      (snap) => {
        current.seeded = snap.exists() && snap.data().seeded === true;
        emit();
      },
      (err) => handleSubError(err, OperationType.GET, 'system/seed_status')
    )
  );

  // 2b. system/empresa
  unsubscribers.push(
    onSnapshot(
      doc(db, 'system', 'empresa'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          current.companyBranding = {
            nome: String(d.nome || 'Portaria'),
            logoBase64: String(d.logoBase64 || ''),
          };
        } else {
          current.companyBranding = {
            nome: 'Portaria',
            logoBase64: '',
          };
        }
        emit();
      },
      (err) => handleSubError(err, OperationType.GET, 'system/empresa')
    )
  );

  // 3. employees
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'employees'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        current.employees = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            qrCode: String(v.qrCode || ''),
            nome: String(v.nome || ''),
            cpf: String(v.cpf || ''),
            matricula: String(v.matricula || ''),
            telefone: typeof v.telefone === 'string' && v.telefone ? v.telefone : undefined,
            foto3x4: typeof v.foto3x4 === 'string' && v.foto3x4 ? v.foto3x4 : undefined,
            cargo: String(v.cargo || ''),
            setor: String(v.setor || ''),
            turno: String(v.turno || ''),
            status: v.status === 'dentro' ? 'dentro' : 'fora',
            ultimoRegistroEm: tsToIso(v.ultimoRegistroEm),
          };
        });
        emit();
      },
      (err) => handleSubError(err, OperationType.LIST, 'employees')
    )
  );

  // 4. machines
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'machines'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        current.machines = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            qrCode: String(v.qrCode || ''),
            codigo: String(v.codigo || ''),
            nome: String(v.nome || ''),
            placa: String(v.placa || ''),
            categoria: String(v.categoria || ''),
            marca: typeof v.marca === 'string' ? v.marca : undefined,
            responsavel: typeof v.responsavel === 'string' && v.responsavel ? v.responsavel : undefined,
            obraPadrao: String(v.obraPadrao || ''),
            horimetro: String(v.horimetro || ''),
            status: v.status === 'obra' ? 'obra' : 'patio',
            motoristaAtual: v.motoristaAtual ? String(v.motoristaAtual) : null,
            destinoAtual: v.destinoAtual ? String(v.destinoAtual) : null,
            ultimoMovimentoEm: tsToIso(v.ultimoMovimentoEm),
            emManutencao: v.emManutencao === true,
            manutencaoModalidade:
              typeof v.manutencaoModalidade === 'string' && v.manutencaoModalidade
                ? v.manutencaoModalidade
                : undefined,
            manutencaoOrigem:
              typeof v.manutencaoOrigem === 'string' && v.manutencaoOrigem
                ? v.manutencaoOrigem
                : undefined,
            manutencaoTransporte:
              typeof v.manutencaoTransporte === 'string' && v.manutencaoTransporte
                ? v.manutencaoTransporte
                : undefined,
            manutencaoDefeito:
              typeof v.manutencaoDefeito === 'string' && v.manutencaoDefeito
                ? v.manutencaoDefeito
                : undefined,
            manutencaoEm: tsToIso(v.manutencaoEm),
          };
        });
        emit();
      },
      (err) => handleSubError(err, OperationType.LIST, 'machines')
    )
  );

  // 5. parts
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'parts'), orderBy('criadoEm', 'desc'), limit(100)),
      (snap) => {
        current.parts = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            qrCode: String(v.qrCode || ''),
            nf: String(v.nf || ''),
            descricao: String(v.descricao || ''),
            quantidade: String(v.quantidade || ''),
            destino: String(v.destino || ''),
            autorizadoPor: String(v.autorizadoPor || ''),
            observacao: String(v.observacao || ''),
            tipoMaterial: typeof v.tipoMaterial === 'string' && v.tipoMaterial ? v.tipoMaterial : undefined,
            responsavelRetirada:
              typeof v.responsavelRetirada === 'string' && v.responsavelRetirada
                ? v.responsavelRetirada
                : undefined,
            documentoResponsavel:
              typeof v.documentoResponsavel === 'string' && v.documentoResponsavel
                ? v.documentoResponsavel
                : undefined,
            itens: parsePartItems(v.itensJson),
            status: v.status === 'liberado' ? 'liberado' : 'pendente',
            criadoEm: tsToIso(v.criadoEm) || new Date().toISOString(),
            liberadoEm: tsToIso(v.liberadoEm),
            conferidoPor: v.conferidoPor ? String(v.conferidoPor) : null,
            placaTransporte: v.placaTransporte ? String(v.placaTransporte) : null,
            observacaoPortaria: v.observacaoPortaria ? String(v.observacaoPortaria) : null,
          };
        });
        emit();
      },
      (err) => handleSubError(err, OperationType.LIST, 'parts')
    )
  );

  // 6. visitors
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'visitors'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        current.visitors = snap.docs.map((d) => {
          const v = d.data();
          const st = v.status === 'dentro' || v.status === 'saiu' ? v.status : 'aguardando';
          return {
            id: d.id,
            qrCode: String(v.qrCode || ''),
            nome: String(v.nome || ''),
            documento: String(v.documento || ''),
            empresa: String(v.empresa || ''),
            motivo: String(v.motivo || ''),
            responsavel: String(v.responsavel || ''),
            placa: String(v.placa || ''),
            dataPrevista: String(v.dataPrevista || ''),
            status: st,
            entradaEm: tsToIso(v.entradaEm),
            saidaEm: tsToIso(v.saidaEm),
          };
        });
        emit();
      },
      (err) => handleSubError(err, OperationType.LIST, 'visitors')
    )
  );

  // 7. Admin-only collections: operators, operator_invites, audit_logs
  if (user.role === 'admin') {
    unsubscribers.push(
      onSnapshot(
        query(collection(db, 'operators'), limit(100)),
        (snap) => {
          current.operators = snap.docs.map((d) => {
            const v = d.data();
            return {
              id: d.id,
              uid: String(v.uid || d.id),
              nome: String(v.nome || ''),
              email: String(v.email || ''),
              cpf: String(v.cpf || ''),
              role: v.role === 'admin' ? 'admin' : 'porteiro',
              ativo: v.ativo === true,
              criadoEm: tsToIso(v.createdAt) || new Date().toISOString(),
            };
          });
          emit();
        },
        (err) => handleSubError(err, OperationType.LIST, 'operators')
      )
    );

    unsubscribers.push(
      onSnapshot(
        query(collection(db, 'operator_invites'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => {
          current.invites = snap.docs.map((d) => {
            const v = d.data();
            return {
              id: d.id,
              nome: String(v.nome || ''),
              email: String(v.email || ''),
              cpf: String(v.cpf || ''),
              role: v.role === 'admin' ? 'admin' : 'porteiro',
              ativo: v.ativo === true,
              criadoEm: tsToIso(v.createdAt) || new Date().toISOString(),
            };
          });
          emit();
        },
        (err) => handleSubError(err, OperationType.LIST, 'operator_invites')
      )
    );

    unsubscribers.push(
      onSnapshot(
        query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(100)),
        (snap) => {
          current.auditLogs = snap.docs.map((d) => {
            const v = d.data();
            const cat =
              v.categoria === 'funcionario' ||
              v.categoria === 'frota' ||
              v.categoria === 'terceiro' ||
              v.categoria === 'peca' ||
              v.categoria === 'guarita'
                ? v.categoria
                : 'guarita';
            return {
              id: d.id,
              timestamp: tsToIso(v.timestamp) || new Date().toISOString(),
              categoria: cat,
              acao: String(v.acao || ''),
              alvo: String(v.alvo || ''),
              detalhes: String(v.detalhes || ''),
              operadorNome: String(v.operadorNome || ''),
              operadorRole: v.operadorRole === 'admin' ? 'admin' : 'porteiro',
            };
          });
          emit();
        },
        (err) => handleSubError(err, OperationType.LIST, 'audit_logs')
      )
    );
  }

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

// ==================== MUTATIONS ====================

export async function registerGuardShiftFs(
  user: AuthUser,
  currentActiveGuard: ActiveGuardInfo | null,
  action: 'entrada' | 'saida'
): Promise<'entrada' | 'saida'> {
  const batch = writeBatch(db);
  const guaritaRef = doc(db, 'system', 'guarita');

  if (action === 'entrada') {
    if (currentActiveGuard && currentActiveGuard.operatorId !== user.id) {
      throw new Error(
        `${currentActiveGuard.nome} ainda não registrou a saída (fim de turno) na guarita. Aguarde a liberação do turno para registrar sua entrada.`
      );
    }
    if (currentActiveGuard?.operatorId === user.id) {
      throw new Error('Sua entrada já está registrada neste turno.');
    }

    batch.set(guaritaRef, {
      ativo: true,
      operatorId: user.id,
      nome: cleanStr(user.nome, 100) || 'Operador',
      cpf: cleanCpf(user.cpf),
      turnoInicio: serverTimestamp(),
      updatedBy: user.id,
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'guarita',
      'Entrada de Vigia / Início de Turno',
      user.nome,
      'Operador registrou entrada e iniciou o turno na guarita',
      user
    );
  } else {
    if (!currentActiveGuard) {
      throw new Error('Não há turno ativo na guarita para registrar saída.');
    }
    if (currentActiveGuard.operatorId !== user.id && user.role !== 'admin') {
      throw new Error(
        `Somente ${currentActiveGuard.nome} pode registrar a saída (fim de turno) atual.`
      );
    }

    batch.set(guaritaRef, {
      ativo: false,
      operatorId: '',
      nome: '',
      cpf: '',
      turnoInicio: null,
      updatedBy: user.id,
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'guarita',
      'Saída de Vigia / Fim de Turno',
      currentActiveGuard.nome,
      currentActiveGuard.operatorId === user.id
        ? 'Operador registrou saída e encerrou o turno na guarita'
        : `Turno encerrado pela administração (${user.nome}) para liberação da guarita`,
      user
    );
  }

  try {
    await batch.commit();
    return action;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system/guarita');
  }
}

export async function saveCompanyBrandingFs(
  user: AuthUser,
  input: { nome: string; logoBase64: string }
): Promise<void> {
  const nome = cleanStr(input.nome, 100) || 'EMPRESA CONVENIADA';
  const logoBase64 = typeof input.logoBase64 === 'string' ? input.logoBase64.trim() : '';

  if (nome.length < 2) {
    throw new Error('Informe o nome da empresa (mínimo 2 caracteres).');
  }
  if (logoBase64.length > 200000) {
    throw new Error('A imagem da logo ficou muito grande. Escolha uma imagem menor.');
  }
  if (
    logoBase64 !== '' &&
    !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(logoBase64)
  ) {
    throw new Error('Formato de imagem inválido. Envie PNG, JPG, WEBP ou GIF.');
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'system', 'empresa'), {
    nome,
    logoBase64,
    updatedBy: user.id,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'guarita',
    'Identidade da Empresa Atualizada',
    nome,
    logoBase64 ? 'Nome e logo da empresa atualizados para os crachás' : 'Nome da empresa atualizado',
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system/empresa');
  }
}

export async function createEmployeeFs(
  user: AuthUser,
  existingEmployees: Employee[],
  input: {
    nome: string;
    cpf: string;
    matricula: string;
    telefone?: string;
    foto3x4?: string;
    cargo: string;
    setor: string;
    turno: string;
  },
  options?: {
    existingOperators?: OperatorRecord[];
    access?: {
      enabled: boolean;
      email: string;
      senha: string;
      role: UserRole;
    };
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const cpf = cleanCpf(input.cpf);
  const matriculaInput = cleanStr(input.matricula, 30);
  const telefone = cleanStr(input.telefone || '', 20);
  const foto3x4Raw = (input.foto3x4 || '').trim();
  const foto3x4 =
    foto3x4Raw &&
    foto3x4Raw.length <= 200000 &&
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(foto3x4Raw)
      ? foto3x4Raw
      : '';
  const cargo = cleanStr(input.cargo, 80);
  const setor = cleanStr(input.setor, 80);
  const turno = cleanStr(input.turno, 40) || '07:00 - 17:00';

  if (nome.length < 2 || cpf.length !== 11 || cargo.length < 2 || setor.length < 2) {
    throw new Error('Preencha nome, CPF (11 dígitos), cargo e setor corretamente.');
  }
  if (turno.length < 2) {
    throw new Error('Informe um turno válido (mínimo 2 caracteres).');
  }
  if (existingEmployees.some((e) => e.cpf === cpf)) {
    throw new Error('Já existe um funcionário cadastrado com este CPF.');
  }

  let newUid = '';
  let authEmail = '';
  let accessRole: UserRole = 'porteiro';

  if (options?.access?.enabled) {
    const existingOps = options.existingOperators || [];
    const rawInput = cleanStr(options.access.email, 160).toLowerCase();
    const rawEmail = !rawInput.includes('@') && cleanCpf(rawInput) === cpf ? '' : rawInput;
    const senha = options.access.senha.trim();
    accessRole = options.access.role === 'admin' ? 'admin' : 'porteiro';

    if (rawEmail && (!rawEmail.includes('@') || !rawEmail.includes('.'))) {
      throw new Error('Informe um e-mail válido ou deixe o campo em branco para entrar com o CPF.');
    }
    if (senha.length < 6) {
      throw new Error('A senha de acesso deve ter no mínimo 6 caracteres.');
    }
    if (existingOps.some((op) => op.cpf === cpf)) {
      throw new Error('Já existe um login de operador cadastrado para este CPF.');
    }

    authEmail = rawEmail || `cpf.${cpf}@guarita.sentinela.app`;
    if (existingOps.some((op) => op.email.toLowerCase() === authEmail)) {
      throw new Error('Já existe um login de operador cadastrado com este e-mail.');
    }

    const secondaryAuth = getSecondaryAuth();
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, senha);
      newUid = cred.user.uid;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Ative o provedor "E-mail/senha" no Firebase Console (Authentication > Sign-in method) para cadastrar acesso com senha.'
        );
      }
      if (code === 'auth/email-already-in-use') {
        throw new Error('Este e-mail ou CPF já possui uma conta cadastrada no Firebase Auth.');
      }
      if (code === 'auth/weak-password') {
        throw new Error('Senha muito fraca. Utilize ao menos 6 caracteres.');
      }
      throw err instanceof Error ? err : new Error('Erro ao criar login de acesso.');
    } finally {
      await signOut(secondaryAuth).catch(() => {});
    }
  }

  const qrCode = nextCode(
    'FUNC',
    existingEmployees.map((e) => e.qrCode),
    1001
  );
  const matricula = matriculaInput || `MAT-${qrCode.split('-')[1]}`;
  const empId = makeDocId('emp');

  const batch = writeBatch(db);
  batch.set(doc(db, 'employees', empId), {
    qrCode,
    nome,
    cpf,
    matricula,
    ...(telefone ? { telefone } : {}),
    ...(foto3x4 ? { foto3x4 } : {}),
    cargo,
    setor,
    turno,
    status: 'fora',
    ultimoRegistroEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'funcionario',
    'Crachá QR Emitido',
    `${nome} (${qrCode})`,
    `Setor: ${setor} · Cargo: ${cargo}`,
    user
  );

  if (options?.access?.enabled && newUid) {
    batch.set(doc(db, 'operators', newUid), {
      uid: newUid,
      nome,
      email: authEmail,
      cpf,
      role: accessRole,
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'cpf_lookup', cpf), {
      cpf,
      authEmail,
      uid: newUid,
      createdBy: user.id,
      createdAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'guarita',
      'Operador Cadastrado (Senha / CPF)',
      `${nome} (${accessRole === 'admin' ? 'RH / Admin' : 'Porteiro'})`,
      `CPF ${cpf.slice(0, 3)}.***.***-${cpf.slice(-2)} · Login: ${authEmail}`,
      user
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `employees/${empId}`);
  }
}

export async function updateEmployeeFs(
  user: AuthUser,
  existingEmployees: Employee[],
  emp: Employee,
  input: {
    nome: string;
    cpf: string;
    matricula: string;
    telefone?: string;
    foto3x4?: string;
    cargo: string;
    setor: string;
    turno: string;
  },
  options?: {
    existingOperators?: OperatorRecord[];
    access?: {
      enabled: boolean;
      email: string;
      senha: string;
      role: UserRole;
    };
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const cpf = cleanCpf(input.cpf);
  const matriculaInput = cleanStr(input.matricula, 30);
  const telefone = cleanStr(input.telefone || '', 20);
  const foto3x4Raw = (input.foto3x4 ?? '').trim();
  const foto3x4 =
    foto3x4Raw &&
    foto3x4Raw.length <= 200000 &&
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(foto3x4Raw)
      ? foto3x4Raw
      : '';
  const cargo = cleanStr(input.cargo, 80);
  const setor = cleanStr(input.setor, 80);
  const turno = cleanStr(input.turno, 40) || '07:00 - 17:00';

  if (nome.length < 2 || cpf.length !== 11 || cargo.length < 2 || setor.length < 2) {
    throw new Error('Preencha nome, CPF (11 dígitos), cargo e setor corretamente.');
  }
  if (turno.length < 2) {
    throw new Error('Informe um turno válido (mínimo 2 caracteres).');
  }
  if (existingEmployees.some((e) => e.id !== emp.id && e.cpf === cpf)) {
    throw new Error('Já existe outro funcionário cadastrado com este CPF.');
  }

  let newUid = '';
  let authEmail = '';
  let accessRole: UserRole = 'porteiro';

  if (options?.access?.enabled) {
    const existingOps = options.existingOperators || [];
    const rawInput = cleanStr(options.access.email, 160).toLowerCase();
    const rawEmail = !rawInput.includes('@') && cleanCpf(rawInput) === cpf ? '' : rawInput;
    const senha = options.access.senha.trim();
    accessRole = options.access.role === 'admin' ? 'admin' : 'porteiro';

    if (rawEmail && (!rawEmail.includes('@') || !rawEmail.includes('.'))) {
      throw new Error('Informe um e-mail válido ou deixe o campo em branco para entrar com o CPF.');
    }
    if (senha.length < 6) {
      throw new Error('A senha de acesso deve ter no mínimo 6 caracteres.');
    }
    if (existingOps.some((op) => op.cpf === cpf)) {
      throw new Error('Já existe um login de operador cadastrado para este CPF.');
    }

    authEmail = rawEmail || `cpf.${cpf}@guarita.sentinela.app`;
    if (existingOps.some((op) => op.email.toLowerCase() === authEmail)) {
      throw new Error('Já existe um login de operador cadastrado com este e-mail.');
    }

    const secondaryAuth = getSecondaryAuth();
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, senha);
      newUid = cred.user.uid;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Ative o provedor "E-mail/senha" no Firebase Console (Authentication > Sign-in method) para cadastrar acesso com senha.'
        );
      }
      if (code === 'auth/email-already-in-use') {
        throw new Error('Este e-mail ou CPF já possui uma conta cadastrada no Firebase Auth.');
      }
      if (code === 'auth/weak-password') {
        throw new Error('Senha muito fraca. Utilize ao menos 6 caracteres.');
      }
      throw err instanceof Error ? err : new Error('Erro ao criar login de acesso.');
    } finally {
      await signOut(secondaryAuth).catch(() => {});
    }
  }

  const matricula = matriculaInput || emp.matricula || `MAT-${emp.qrCode.split('-')[1] || '0000'}`;

  const batch = writeBatch(db);
  batch.update(doc(db, 'employees', emp.id), {
    nome,
    cpf,
    matricula,
    telefone,
    foto3x4,
    cargo,
    setor,
    turno,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'funcionario',
    'Cadastro Atualizado',
    `${nome} (${emp.qrCode})`,
    `Setor: ${setor} · Cargo: ${cargo} · Matrícula: ${matricula}`,
    user
  );

  if (options?.access?.enabled && newUid) {
    batch.set(doc(db, 'operators', newUid), {
      uid: newUid,
      nome,
      email: authEmail,
      cpf,
      role: accessRole,
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'cpf_lookup', cpf), {
      cpf,
      authEmail,
      uid: newUid,
      createdBy: user.id,
      createdAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'guarita',
      'Operador Cadastrado (Senha / CPF)',
      `${nome} (${accessRole === 'admin' ? 'RH / Admin' : 'Porteiro'})`,
      `CPF ${cpf.slice(0, 3)}.***.***-${cpf.slice(-2)} · Login: ${authEmail}`,
      user
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
  }
}

export async function deleteEmployeeFs(user: AuthUser, emp: Employee): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'employees', emp.id));
  addAuditEntryToBatch(
    batch,
    'funcionario',
    'Cadastro Removido',
    `${emp.nome} (${emp.qrCode})`,
    'Cadastro desligado do quadro ativo',
    user
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `employees/${emp.id}`);
  }
}

export async function createMachineFs(
  user: AuthUser,
  existingMachines: Machine[],
  input: {
    codigo: string;
    nome: string;
    placa: string;
    categoria: string;
    marca?: string;
    responsavel?: string;
    obraPadrao: string;
    horimetro: string;
  }
): Promise<void> {
  const codigo = cleanStr(input.codigo, 30).toUpperCase();
  const nome = cleanStr(input.nome, 120);
  const placa = cleanStr(input.placa, 40).toUpperCase() || 'S/ Placa';
  const categoria = cleanStr(input.categoria, 80) || 'Maquinário Pesado / Linha Amarela';
  const marca = cleanStr(input.marca || '', 60);
  const responsavel = cleanStr(input.responsavel || '', 100);
  const obraPadrao = cleanStr(input.obraPadrao, 100) || 'Pátio Central';
  const horimetro = cleanStr(input.horimetro, 30) || '0 h';

  if (codigo.length < 2 || nome.length < 2) {
    throw new Error('Preencha patrimônio/código e modelo do equipamento.');
  }

  const qrCode = nextCode(
    'MAQ',
    existingMachines.map((m) => m.qrCode),
    2001
  );
  const maqId = makeDocId('maq');

  const batch = writeBatch(db);
  batch.set(doc(db, 'machines', maqId), {
    qrCode,
    codigo,
    nome,
    placa,
    categoria,
    ...(marca ? { marca } : {}),
    ...(responsavel ? { responsavel } : {}),
    obraPadrao,
    horimetro,
    status: 'patio',
    motoristaAtual: null,
    destinoAtual: null,
    ultimoMovimentoEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'frota',
    'Patrimônio Cadastrado',
    `${codigo} · ${nome}`,
    `${marca ? `Marca: ${marca} · ` : ''}${placa !== 'S/ Placa' ? `Placa: ${placa} · ` : ''}${responsavel ? `Resp.: ${responsavel} · ` : ''}Tag QR: ${qrCode}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `machines/${maqId}`);
  }
}

export async function updateMachineFs(
  user: AuthUser,
  existingMachines: Machine[],
  maq: Machine,
  input: {
    codigo: string;
    nome: string;
    placa: string;
    categoria: string;
    marca?: string;
    responsavel?: string;
    obraPadrao: string;
    horimetro: string;
  }
): Promise<void> {
  const codigo = cleanStr(input.codigo, 30).toUpperCase();
  const nome = cleanStr(input.nome, 120);
  const placa = cleanStr(input.placa, 40).toUpperCase() || 'S/ Placa';
  const categoria = cleanStr(input.categoria, 80) || maq.categoria;
  const marca = cleanStr(input.marca || '', 60);
  const responsavel = cleanStr(input.responsavel || '', 100);
  const obraPadrao = cleanStr(input.obraPadrao, 100) || 'Pátio Central';
  const horimetro = cleanStr(input.horimetro, 30) || maq.horimetro || '0 h';

  if (codigo.length < 2 || nome.length < 2) {
    throw new Error('Preencha patrimônio/código e modelo do equipamento.');
  }
  if (existingMachines.some((m) => m.id !== maq.id && m.codigo.toUpperCase() === codigo)) {
    throw new Error('Já existe outro patrimônio cadastrado com este código.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'machines', maq.id), {
    codigo,
    nome,
    placa,
    categoria,
    marca,
    responsavel,
    obraPadrao,
    horimetro,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'frota',
    'Patrimônio Atualizado',
    `${codigo} · ${nome}`,
    `${marca ? `Marca: ${marca} · ` : ''}${placa !== 'S/ Placa' ? `Placa: ${placa} · ` : ''}${responsavel ? `Resp.: ${responsavel} · ` : ''}Obra padrão: ${obraPadrao}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `machines/${maq.id}`);
  }
}

export async function deleteMachineFs(user: AuthUser, maq: Machine): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'machines', maq.id));
  addAuditEntryToBatch(
    batch,
    'frota',
    'Patrimônio Baixado',
    `${maq.codigo} · ${maq.nome}`,
    'Removido da listagem ativa de frota',
    user
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `machines/${maq.id}`);
  }
}

export interface PartReleaseInput {
  nf?: string;
  descricao?: string;
  quantidade?: string;
  destino: string;
  observacao: string;
  tipoMaterial?: string;
  responsavelRetirada?: string;
  documentoResponsavel?: string;
  itens?: PartReleaseItem[];
}

function buildNormalizedPartPayload(
  input: PartReleaseInput,
  fallbackNf: string
): {
  nf: string;
  descricao: string;
  quantidade: string;
  destino: string;
  observacao: string;
  tipoMaterial: string;
  responsavelRetirada: string;
  documentoResponsavel: string;
  itens: PartReleaseItem[];
  itensJson: string;
} {
  const nf = cleanStr(input.nf || '', 40).toUpperCase() || fallbackNf;
  const destino = cleanStr(input.destino, 100);
  const observacao = cleanStr(input.observacao, 180);
  const tipoMaterial = cleanStr(input.tipoMaterial || '', 60) || 'Peças e Acessórios';
  const responsavelRetirada = cleanStr(input.responsavelRetirada || '', 100);
  const documentoResponsavel = cleanStr(input.documentoResponsavel || '', 30);

  const normalizedItems: PartReleaseItem[] = [];
  for (const item of input.itens || []) {
    const desc = cleanStr(item.descricao, 90);
    if (!desc) continue;
    const cat = cleanStr(item.categoria, 35) || 'Peça';
    const cod = cleanStr(item.codigo || '', 30);
    const qtd = cleanStr(item.quantidade, 30) || '1 un';
    normalizedItems.push({
      categoria: cat,
      ...(cod ? { codigo: cod } : {}),
      descricao: desc,
      quantidade: qtd,
    });
  }

  const rawDesc = cleanStr(input.descricao || '', 140);
  const rawQtd = cleanStr(input.quantidade || '', 50) || '1 volume';
  if (normalizedItems.length === 0 && rawDesc.length >= 2) {
    normalizedItems.push({
      categoria: tipoMaterial,
      descricao: rawDesc,
      quantidade: rawQtd,
    });
  }

  if (nf.length < 2 || normalizedItems.length === 0 || destino.length < 2) {
    throw new Error('Informe número da NF, ao menos 1 peça/acessório e o destino.');
  }

  const firstItem = normalizedItems[0];
  const descricao =
    normalizedItems.length === 1
      ? cleanStr(firstItem.descricao, 140)
      : cleanStr(
          `${firstItem.descricao} (+${normalizedItems.length - 1} ${
            normalizedItems.length - 1 === 1 ? 'item' : 'itens'
          })`,
          140
        );
  const quantidade =
    normalizedItems.length === 1
      ? cleanStr(firstItem.quantidade, 50) || '1 un'
      : cleanStr(`${normalizedItems.length} itens na NF`, 50);

  const itensJson = JSON.stringify(normalizedItems);
  if (itensJson.length > 8000) {
    throw new Error('A lista de itens excedeu o limite permitido por NF. Divida em duas NFs.');
  }

  return {
    nf,
    descricao,
    quantidade,
    destino,
    observacao,
    tipoMaterial,
    responsavelRetirada,
    documentoResponsavel,
    itens: normalizedItems,
    itensJson,
  };
}

export async function createPartReleaseFs(
  user: AuthUser,
  existingParts: PartRelease[],
  input: PartReleaseInput
): Promise<PartRelease> {
  const payload = buildNormalizedPartPayload(input, nextNfNumber(existingParts));

  const qrCode = nextCode(
    'PEC',
    existingParts.map((p) => p.qrCode),
    3001
  );
  const partId = makeDocId('pec');
  const autorizadoPor = cleanStr(user.nome, 100) || 'RH / Admin';

  const batch = writeBatch(db);
  batch.set(doc(db, 'parts', partId), {
    qrCode,
    nf: payload.nf,
    descricao: payload.descricao,
    quantidade: payload.quantidade,
    destino: payload.destino,
    autorizadoPor,
    observacao: payload.observacao,
    tipoMaterial: payload.tipoMaterial,
    responsavelRetirada: payload.responsavelRetirada,
    documentoResponsavel: payload.documentoResponsavel,
    itensJson: payload.itensJson,
    status: 'pendente',
    criadoEm: serverTimestamp(),
    liberadoEm: null,
    conferidoPor: null,
    placaTransporte: null,
    observacaoPortaria: null,
    createdBy: user.id,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'peca',
    'NF / Guia de Saída Emitida',
    `${payload.nf} · ${payload.descricao}`,
    `${payload.responsavelRetirada ? `Portador: ${payload.responsavelRetirada} · ` : ''}Qtd: ${payload.quantidade} · Destino: ${payload.destino}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `parts/${partId}`);
  }

  return {
    id: partId,
    qrCode,
    nf: payload.nf,
    descricao: payload.descricao,
    quantidade: payload.quantidade,
    destino: payload.destino,
    autorizadoPor,
    observacao: payload.observacao,
    tipoMaterial: payload.tipoMaterial,
    responsavelRetirada: payload.responsavelRetirada || undefined,
    documentoResponsavel: payload.documentoResponsavel || undefined,
    itens: payload.itens,
    status: 'pendente',
    criadoEm: new Date().toISOString(),
    liberadoEm: null,
    conferidoPor: null,
    placaTransporte: null,
    observacaoPortaria: null,
  };
}

export async function updatePartReleaseFs(
  user: AuthUser,
  part: PartRelease,
  input: PartReleaseInput
): Promise<void> {
  const payload = buildNormalizedPartPayload(input, part.nf);

  const batch = writeBatch(db);
  batch.update(doc(db, 'parts', part.id), {
    nf: payload.nf,
    descricao: payload.descricao,
    quantidade: payload.quantidade,
    destino: payload.destino,
    observacao: payload.observacao,
    tipoMaterial: payload.tipoMaterial,
    responsavelRetirada: payload.responsavelRetirada,
    documentoResponsavel: payload.documentoResponsavel,
    itensJson: payload.itensJson,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'peca',
    'NF / Guia de Peças Atualizada',
    `${payload.nf} · ${payload.descricao}`,
    `${payload.responsavelRetirada ? `Portador: ${payload.responsavelRetirada} · ` : ''}Qtd: ${payload.quantidade} · Destino: ${payload.destino}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parts/${part.id}`);
  }
}

export async function deletePartReleaseFs(user: AuthUser, part: PartRelease): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'parts', part.id));
  addAuditEntryToBatch(
    batch,
    'peca',
    'Autorização de Peças Excluída',
    `${part.nf} · ${part.descricao}`,
    `Guia ${part.qrCode} removida pela administração`,
    user
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `parts/${part.id}`);
  }
}

export async function createVisitorFs(
  user: AuthUser,
  existingVisitors: Visitor[],
  input: {
    nome: string;
    documento: string;
    empresa: string;
    motivo: string;
    responsavel: string;
    placa: string;
    dataPrevista: string;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const documento = cleanStr(input.documento, 30);
  const empresa = cleanStr(input.empresa, 100);
  const motivo = cleanStr(input.motivo, 140);
  const responsavel = cleanStr(input.responsavel, 100) || cleanStr(user.nome, 100) || 'Portaria';
  const placa = cleanStr(input.placa, 20).toUpperCase();
  const dataPrevista = cleanStr(input.dataPrevista, 40) || 'Hoje';

  if (nome.length < 2 || documento.length < 3 || empresa.length < 2 || motivo.length < 2) {
    throw new Error('Informe nome, documento (mín. 3 caracteres), empresa e motivo da visita.');
  }

  const qrCode = nextCode(
    'VIS',
    existingVisitors.map((v) => v.qrCode),
    4001
  );
  const visId = makeDocId('vis');

  const batch = writeBatch(db);
  batch.set(doc(db, 'visitors', visId), {
    qrCode,
    nome,
    documento,
    empresa,
    motivo,
    responsavel,
    placa,
    dataPrevista,
    status: 'aguardando',
    entradaEm: null,
    saidaEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'terceiro',
    'Terceiro Pré-Cadastrado',
    `${nome} (${empresa})`,
    `Documento: ${documento} · Responsável: ${responsavel} · Passe: ${qrCode}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `visitors/${visId}`);
  }
}

export async function updateVisitorFs(
  user: AuthUser,
  visitor: Visitor,
  input: {
    nome: string;
    documento: string;
    empresa: string;
    motivo: string;
    responsavel: string;
    placa: string;
    dataPrevista: string;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const documento = cleanStr(input.documento, 30);
  const empresa = cleanStr(input.empresa, 100);
  const motivo = cleanStr(input.motivo, 140);
  const responsavel = cleanStr(input.responsavel, 100) || visitor.responsavel || cleanStr(user.nome, 100);
  const placa = cleanStr(input.placa, 20).toUpperCase();
  const dataPrevista = cleanStr(input.dataPrevista, 40) || 'Hoje';

  if (nome.length < 2 || documento.length < 3 || empresa.length < 2 || motivo.length < 2) {
    throw new Error('Informe nome, documento (mín. 3 caracteres), empresa e motivo da visita.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'visitors', visitor.id), {
    nome,
    documento,
    empresa,
    motivo,
    responsavel,
    placa,
    dataPrevista,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'terceiro',
    'Cadastro de Terceiro Atualizado',
    `${nome} (${empresa})`,
    `Doc.: ${documento} · Resp.: ${responsavel} · Passe: ${visitor.qrCode}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `visitors/${visitor.id}`);
  }
}

export async function deleteVisitorFs(user: AuthUser, visitor: Visitor): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'visitors', visitor.id));
  addAuditEntryToBatch(
    batch,
    'terceiro',
    'Cadastro de Terceiro Excluído',
    `${visitor.nome} (${visitor.empresa})`,
    `Passe ${visitor.qrCode} removido da listagem`,
    user
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `visitors/${visitor.id}`);
  }
}

export async function signInWithEmailOrCpf(
  identifier: string,
  senha: string
): Promise<void> {
  const trimmed = identifier.trim();
  if (!trimmed || !senha) {
    throw new Error('Informe seu e-mail ou CPF e a senha de acesso.');
  }

  let authEmail = '';
  if (trimmed.includes('@')) {
    authEmail = trimmed.toLowerCase();
  } else {
    const cpfDigits = cleanCpf(trimmed);
    if (cpfDigits.length !== 11) {
      throw new Error('Informe um e-mail válido ou os 11 números do CPF.');
    }
    const lookupPath = `cpf_lookup/${cpfDigits}`;
    let snap;
    try {
      snap = await getDoc(doc(db, 'cpf_lookup', cpfDigits));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, lookupPath);
    }
    if (!snap.exists()) {
      throw new Error('CPF não cadastrado no sistema. Solicite o cadastro ao RH / Admin.');
    }
    authEmail = String(snap.data().authEmail || '').trim().toLowerCase();
    if (!authEmail) {
      throw new Error('Cadastro de CPF incompleto. Contate o RH / Admin.');
    }
  }

  try {
    await signInWithEmailAndPassword(auth, authEmail, senha);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'O provedor E-mail/Senha ainda não está ativado no Firebase Console (Authentication > Sign-in method > E-mail/senha).'
      );
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      throw new Error('E-mail/CPF ou senha inválidos.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Muitas tentativas seguidas. Aguarde alguns instantes.');
    }
    throw err instanceof Error ? err : new Error('Erro ao validar credenciais.');
  }
}

export async function createOperatorWithCredentialsFs(
  adminUser: AuthUser,
  existingOperators: OperatorRecord[],
  input: {
    nome: string;
    email: string;
    cpf: string;
    senha: string;
    role: UserRole;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const rawInput = cleanStr(input.email, 160).toLowerCase();
  const rawInputDigits = cleanCpf(rawInput);
  let cpf = cleanCpf(input.cpf);
  let rawEmail = rawInput;
  if (rawInput && !rawInput.includes('@') && rawInputDigits.length === 11) {
    if (!cpf) cpf = rawInputDigits;
    if (cpf === rawInputDigits) rawEmail = '';
  }
  const senha = input.senha.trim();
  const role: UserRole = input.role === 'admin' ? 'admin' : 'porteiro';

  if (nome.length < 2) {
    throw new Error('Informe o nome completo do operador.');
  }
  if (!rawEmail && cpf.length !== 11) {
    throw new Error('Informe o e-mail de acesso ou o CPF (11 dígitos) do operador.');
  }
  if (rawEmail && (!rawEmail.includes('@') || !rawEmail.includes('.'))) {
    throw new Error('Informe um e-mail válido ou deixe o campo em branco para usar apenas o CPF.');
  }
  if (cpf.length > 0 && cpf.length !== 11) {
    throw new Error('O CPF deve conter exatamente 11 dígitos numéricos.');
  }
  if (senha.length < 6) {
    throw new Error('A senha deve ter no mínimo 6 caracteres.');
  }
  if (cpf && existingOperators.some((op) => op.cpf === cpf)) {
    throw new Error('Já existe um operador cadastrado com este CPF.');
  }

  const authEmail = rawEmail || `cpf.${cpf}@guarita.sentinela.app`;
  if (existingOperators.some((op) => op.email.toLowerCase() === authEmail)) {
    throw new Error('Já existe um operador cadastrado com este e-mail.');
  }

  const secondaryAuth = getSecondaryAuth();
  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, senha);
    newUid = cred.user.uid;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Ative o provedor "E-mail/senha" no Firebase Console (Authentication > Sign-in method) para cadastrar operadores com senha.'
      );
    }
    if (code === 'auth/email-already-in-use') {
      throw new Error('Este e-mail ou CPF já possui uma conta cadastrada no Firebase Auth.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Senha muito fraca. Utilize ao menos 6 caracteres.');
    }
    throw err instanceof Error ? err : new Error('Erro ao criar usuário de acesso.');
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'operators', newUid), {
    uid: newUid,
    nome,
    email: authEmail,
    cpf,
    role,
    ativo: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (cpf.length === 11) {
    batch.set(doc(db, 'cpf_lookup', cpf), {
      cpf,
      authEmail,
      uid: newUid,
      createdBy: adminUser.id,
      createdAt: serverTimestamp(),
    });
  }

  addAuditEntryToBatch(
    batch,
    'guarita',
    'Operador Cadastrado (Senha / CPF)',
    `${nome} (${role === 'admin' ? 'RH / Admin' : 'Porteiro'})`,
    `${cpf ? `CPF ${cpf.slice(0, 3)}.***.***-${cpf.slice(-2)} · ` : ''}Login: ${authEmail}`,
    adminUser
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `operators/${newUid}`);
  }
}

export async function createOperatorInviteFs(
  user: AuthUser,
  existingInvites: OperatorInvite[],
  input: {
    nome: string;
    email: string;
    cpf: string;
    role: UserRole;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const email = cleanStr(input.email, 160).toLowerCase();
  const cpf = cleanCpf(input.cpf);
  const role: UserRole = input.role === 'admin' ? 'admin' : 'porteiro';

  if (nome.length < 2 || !email.includes('@') || email.length < 5) {
    throw new Error('Informe o nome completo e um e-mail Google válido.');
  }
  if (cpf.length > 0 && cpf.length !== 11) {
    throw new Error('Se informado, o CPF deve conter 11 dígitos numéricos.');
  }
  if (existingInvites.some((inv) => inv.email.toLowerCase() === email)) {
    throw new Error('Este e-mail Google já possui autorização cadastrada.');
  }

  const inviteId = makeDocId('inv');
  const batch = writeBatch(db);
  batch.set(doc(db, 'operator_invites', inviteId), {
    nome,
    email,
    cpf,
    role,
    ativo: true,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'guarita',
    'Operador Autorizado (Google)',
    `${nome} (${role === 'admin' ? 'RH / Admin' : 'Porteiro'})`,
    `E-mail autorizado: ${email}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `operator_invites/${inviteId}`);
  }
}

export async function updateOperatorInviteFs(
  user: AuthUser,
  existingInvites: OperatorInvite[],
  invite: OperatorInvite,
  input: {
    nome: string;
    cpf: string;
    role: UserRole;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const cpf = cleanCpf(input.cpf);
  const role: UserRole = input.role === 'admin' ? 'admin' : 'porteiro';

  if (nome.length < 2) {
    throw new Error('Informe o nome completo (mínimo 2 caracteres).');
  }
  if (cpf.length > 0 && cpf.length !== 11) {
    throw new Error('Se informado, o CPF deve conter 11 dígitos numéricos.');
  }
  if (cpf && existingInvites.some((inv) => inv.id !== invite.id && inv.cpf === cpf)) {
    throw new Error('Já existe outro convite cadastrado com este CPF.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'operator_invites', invite.id), {
    nome,
    cpf,
    role,
    ativo: invite.ativo,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'guarita',
    'Autorização Google Atualizada',
    `${nome} (${role === 'admin' ? 'RH / Admin' : 'Porteiro'})`,
    `E-mail: ${invite.email}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `operator_invites/${invite.id}`);
  }
}

export async function deleteOperatorInviteFs(
  user: AuthUser,
  invite: OperatorInvite
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'operator_invites', invite.id));
  addAuditEntryToBatch(
    batch,
    'guarita',
    'Autorização de E-mail Removida',
    invite.nome,
    `E-mail ${invite.email} removido da lista de convites`,
    user
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `operator_invites/${invite.id}`);
  }
}

export async function updateOperatorFs(
  adminUser: AuthUser,
  existingOperators: OperatorRecord[],
  target: OperatorRecord,
  input: {
    nome: string;
    cpf: string;
    role: UserRole;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const cpf = cleanCpf(input.cpf);
  const role: UserRole =
    target.id === adminUser.id ? target.role : input.role === 'admin' ? 'admin' : 'porteiro';

  if (nome.length < 2) {
    throw new Error('Informe o nome completo do operador.');
  }
  if (cpf.length > 0 && cpf.length !== 11) {
    throw new Error('Se informado, o CPF deve conter exatamente 11 dígitos numéricos.');
  }
  if (cpf && existingOperators.some((op) => op.id !== target.id && op.cpf === cpf)) {
    throw new Error('Já existe outro operador cadastrado com este CPF.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'operators', target.id), {
    nome,
    cpf,
    role,
    ativo: target.ativo,
    updatedAt: serverTimestamp(),
  });

  if (target.cpf !== cpf) {
    if (target.cpf && target.cpf.length === 11) {
      batch.delete(doc(db, 'cpf_lookup', target.cpf));
    }
    if (cpf.length === 11) {
      batch.set(doc(db, 'cpf_lookup', cpf), {
        cpf,
        authEmail: target.email,
        uid: target.uid,
        createdBy: adminUser.id,
        createdAt: serverTimestamp(),
      });
    }
  }

  addAuditEntryToBatch(
    batch,
    'guarita',
    'Operador Atualizado',
    `${nome} (${role === 'admin' ? 'RH / Admin' : 'Porteiro'})`,
    `Cadastro de acesso atualizado (${target.email})`,
    adminUser
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `operators/${target.id}`);
  }
}

export async function deleteOperatorFs(
  adminUser: AuthUser,
  target: OperatorRecord,
  activeGuard: ActiveGuardInfo | null
): Promise<void> {
  if (target.id === adminUser.id) {
    throw new Error('Não é possível excluir o próprio usuário logado.');
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'operators', target.id));
  if (target.cpf && target.cpf.length === 11) {
    batch.delete(doc(db, 'cpf_lookup', target.cpf));
  }
  if (activeGuard?.operatorId === target.id) {
    batch.set(doc(db, 'system', 'guarita'), {
      ativo: false,
      operatorId: '',
      nome: '',
      cpf: '',
      turnoInicio: null,
      updatedBy: adminUser.id,
      updatedAt: serverTimestamp(),
    });
  }

  addAuditEntryToBatch(
    batch,
    'guarita',
    'Operador Excluído',
    target.nome,
    `Acesso removido do sistema (${target.email})`,
    adminUser
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `operators/${target.id}`);
  }
}

export async function toggleOperatorActiveFs(
  user: AuthUser,
  target: OperatorRecord,
  activeGuard: ActiveGuardInfo | null
): Promise<void> {
  if (target.id === user.id) {
    throw new Error('Não é possível desativar o próprio usuário logado.');
  }
  const nextActive = !target.ativo;
  const batch = writeBatch(db);
  batch.update(doc(db, 'operators', target.id), {
    ativo: nextActive,
    updatedAt: serverTimestamp(),
  });

  if (!nextActive && activeGuard?.operatorId === target.id) {
    batch.set(doc(db, 'system', 'guarita'), {
      ativo: false,
      operatorId: '',
      nome: '',
      cpf: '',
      turnoInicio: null,
      updatedBy: user.id,
      updatedAt: serverTimestamp(),
    });
  }

  addAuditEntryToBatch(
    batch,
    'guarita',
    nextActive ? 'Operador Reativado' : 'Operador Desativado',
    target.nome,
    `Perfil: ${target.role === 'admin' ? 'RH / Admin' : 'Porteiro'} (${target.email})`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `operators/${target.id}`);
  }
}

function matchesTrailingCode(candidate: string, queryNorm: string): boolean {
  const upper = candidate.trim().toUpperCase();
  const lastDash = upper.lastIndexOf('-');
  if (lastDash < 0) return false;
  const suffix = upper.slice(lastDash + 1);
  if (!suffix) return false;
  if (suffix === queryNorm) return true;
  if (/^\d+$/.test(queryNorm) && /^\d+$/.test(suffix)) {
    return Number(suffix) === Number(queryNorm);
  }
  return false;
}

export function findScanMatch(state: AppStatePayload, rawCode: string): ScanMatch {
  const trimmed = rawCode.trim();
  if (!trimmed) {
    throw new Error('Informe ou escaneie um código válido.');
  }
  const normalized = trimmed.toUpperCase();
  const digitsOnly = trimmed.replace(/\D/g, '');

  // 1. Exact primary identifier matches (full QR code, CPF, asset code, plate, doc, NF)
  const empPrimaryExact = state.employees.find(
    (e) =>
      e.qrCode.toUpperCase() === normalized ||
      (digitsOnly.length === 11 && e.cpf === digitsOnly)
  );
  if (empPrimaryExact) return { kind: 'employee', item: empPrimaryExact };

  const maqExact = state.machines.find(
    (m) =>
      m.qrCode.toUpperCase() === normalized ||
      m.codigo.toUpperCase() === normalized ||
      m.placa.toUpperCase() === normalized
  );
  if (maqExact) return { kind: 'machine', item: maqExact };

  const visExact = state.visitors.find(
    (v) =>
      v.qrCode.toUpperCase() === normalized ||
      (digitsOnly.length >= 6 && v.documento.replace(/\D/g, '') === digitsOnly)
  );
  if (visExact) return { kind: 'visitor', item: visExact };

  const partExact = state.parts.find(
    (p) => p.qrCode.toUpperCase() === normalized || p.nf.toUpperCase() === normalized
  );
  if (partExact) return { kind: 'part', item: partExact };

  // 2. Fast shorthand lookup by trailing QR code number (e.g. "1004" -> "FUNC-1004", "2001" -> "MAQ-2001")
  const empQrShort = state.employees.find((e) => matchesTrailingCode(e.qrCode, normalized));
  if (empQrShort) return { kind: 'employee', item: empQrShort };

  const maqQrShort = state.machines.find((m) => matchesTrailingCode(m.qrCode, normalized));
  if (maqQrShort) return { kind: 'machine', item: maqQrShort };

  const visShort = state.visitors.find((v) => matchesTrailingCode(v.qrCode, normalized));
  if (visShort) return { kind: 'visitor', item: visShort };

  const partShort = state.parts.find((p) => matchesTrailingCode(p.qrCode, normalized));
  if (partShort) return { kind: 'part', item: partShort };

  // 3. Fallback matches by employee registration (matrícula) or machine asset code suffix
  const empMatExact = state.employees.find(
    (e) => e.matricula.toUpperCase() === normalized
  );
  if (empMatExact) return { kind: 'employee', item: empMatExact };

  const empMatShort = state.employees.find((e) => matchesTrailingCode(e.matricula, normalized));
  if (empMatShort) return { kind: 'employee', item: empMatShort };

  const maqCodeShort = state.machines.find((m) => matchesTrailingCode(m.codigo, normalized));
  if (maqCodeShort) return { kind: 'machine', item: maqCodeShort };

  const partNfShort = state.parts.find(
    (p) =>
      p.nf.replace(/\D/g, '') !== '' &&
      digitsOnly !== '' &&
      Number(p.nf.replace(/\D/g, '')) === Number(digitsOnly)
  );
  if (partNfShort) return { kind: 'part', item: partNfShort };

  throw new Error(`Nenhum registro encontrado para o código "${trimmed}".`);
}

export async function toggleEmployeeGateFs(
  user: AuthUser,
  emp: Employee,
  via: 'qr' | 'manual'
): Promise<void> {
  const nextStatus = emp.status === 'dentro' ? 'fora' : 'dentro';
  const viaLabel = via === 'qr' ? 'Leitura QR Code' : 'Registro Manual';

  const batch = writeBatch(db);
  batch.update(doc(db, 'employees', emp.id), {
    status: nextStatus,
    ultimoRegistroEm: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'funcionario',
    nextStatus === 'dentro' ? `Entrada (${viaLabel})` : `Saída (${viaLabel})`,
    `${emp.nome} (${emp.qrCode})`,
    `Setor: ${emp.setor} · Matrícula: ${emp.matricula}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
  }
}

export async function moveMachineGateFs(
  user: AuthUser,
  machine: Machine,
  payload: { motorista?: string; destinoObra?: string; horimetro?: string }
): Promise<void> {
  const horimetro = cleanStr(payload.horimetro || '', 30) || machine.horimetro;
  const batch = writeBatch(db);

  if (machine.status === 'patio') {
    if (machine.emManutencao) {
      throw new Error(
        'Equipamento bloqueado para oficina/manutenção. Solicite liberação da Administração.'
      );
    }
    const motorista = cleanStr(payload.motorista || '', 100);
    const destinoObra = cleanStr(payload.destinoObra || '', 120) || machine.obraPadrao;
    if (motorista.length < 2) {
      throw new Error('Informe o nome do motorista/operador responsável.');
    }

    batch.update(doc(db, 'machines', machine.id), {
      status: 'obra',
      motoristaAtual: motorista,
      destinoAtual: destinoObra,
      horimetro,
      ultimoMovimentoEm: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'frota',
      'Saída de Frota para Obra',
      `${machine.codigo} · ${machine.nome} (${machine.placa})`,
      `Motorista: ${motorista} · Destino: ${destinoObra} · Leitura: ${horimetro}`,
      user
    );
  } else {
    const prevDriver = machine.motoristaAtual || 'Não informado';
    const prevSite = machine.destinoAtual || machine.obraPadrao;

    batch.update(doc(db, 'machines', machine.id), {
      status: 'patio',
      motoristaAtual: null,
      destinoAtual: null,
      horimetro,
      ultimoMovimentoEm: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'frota',
      'Retorno de Frota ao Pátio',
      `${machine.codigo} · ${machine.nome} (${machine.placa})`,
      `Retornou de: ${prevSite} · Condutor: ${prevDriver} · Leitura: ${horimetro}`,
      user
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `machines/${machine.id}`);
  }
}

function parseNumericReading(val: string): number {
  const cleaned = val.replace(/[^0-9.,]/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export async function registerWorkshopArrivalGateFs(
  user: AuthUser,
  existingMachines: Machine[],
  input: {
    patrimonioOuPlaca: string;
    modalidade: string;
    origem: string;
    transportePlaca: string;
    horimetro: string;
    defeito: string;
  }
): Promise<{ codigo: string; isNew: boolean }> {
  const cod = cleanStr(input.patrimonioOuPlaca, 40).toUpperCase();
  const modalidade = cleanStr(input.modalidade, 80) || 'Embarcada (Carreta Prancha)';
  const origem = cleanStr(input.origem, 100);
  const transportePlaca = cleanStr(input.transportePlaca, 30).toUpperCase() || 'N/A';
  const defeito = cleanStr(input.defeito, 240);
  const rawHorimetro = cleanStr(input.horimetro, 30) || '0';

  if (cod.length < 2 || origem.length < 2 || defeito.length < 2) {
    throw new Error('Informe o nº de patrimônio/placa, origem e defeito relatado.');
  }

  const matched = existingMachines.find(
    (m) =>
      m.codigo.toUpperCase() === cod ||
      m.placa.toUpperCase() === cod ||
      m.qrCode.toUpperCase() === cod ||
      matchesTrailingCode(m.qrCode, cod) ||
      matchesTrailingCode(m.codigo, cod)
  );

  const batch = writeBatch(db);
  const details = `${cod} · Chegada: ${modalidade} | Origem: ${origem} | Prancha/Guincho: ${transportePlaca} | Defeito: ${defeito}`;

  if (matched) {
    const currentNum = parseNumericReading(matched.horimetro);
    const incomingNum = parseNumericReading(rawHorimetro);
    const nextHorimetro =
      incomingNum > currentNum && rawHorimetro !== '0' ? rawHorimetro : matched.horimetro;

    batch.update(doc(db, 'machines', matched.id), {
      status: 'patio',
      motoristaAtual: null,
      destinoAtual: null,
      horimetro: nextHorimetro,
      ultimoMovimentoEm: serverTimestamp(),
      emManutencao: true,
      manutencaoModalidade: modalidade,
      manutencaoOrigem: origem,
      manutencaoTransporte: transportePlaca,
      manutencaoDefeito: defeito,
      manutencaoEm: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'frota',
      'Entrada Oficina / Manutenção',
      `${matched.codigo} · ${matched.nome} (${matched.placa})`,
      details,
      user
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `machines/${matched.id}`);
    }
    return { codigo: matched.codigo, isNew: false };
  }

  const qrCode = nextCode(
    'MAQ',
    existingMachines.map((m) => m.qrCode),
    2001
  );
  const maqId = makeDocId('maq');
  const codigoFinal = cod.slice(0, 30);

  batch.set(doc(db, 'machines', maqId), {
    qrCode,
    codigo: codigoFinal,
    nome: cleanStr(`Recebido p/ Oficina (Origem: ${origem})`, 120),
    placa: 'VERIFICAR',
    categoria: 'Manutenção / Oficina',
    obraPadrao: origem,
    horimetro: rawHorimetro,
    status: 'patio',
    motoristaAtual: null,
    destinoAtual: null,
    ultimoMovimentoEm: serverTimestamp(),
    emManutencao: true,
    manutencaoModalidade: modalidade,
    manutencaoOrigem: origem,
    manutencaoTransporte: transportePlaca,
    manutencaoDefeito: defeito,
    manutencaoEm: serverTimestamp(),
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'frota',
    'Entrada Oficina / Manutenção (Provisório)',
    `${codigoFinal} (${qrCode})`,
    details,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `machines/${maqId}`);
  }
  return { codigo: codigoFinal, isNew: true };
}

export async function releaseMachineFromWorkshopFs(
  user: AuthUser,
  machine: Machine
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'machines', machine.id), {
    emManutencao: false,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'frota',
    'Liberação de Oficina / Manutenção',
    `${machine.codigo} · ${machine.nome} (${machine.placa})`,
    'Equipamento liberado pela Administração para operação normal',
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `machines/${machine.id}`);
  }
}

export async function stepVisitorGateFs(
  user: AuthUser,
  visitor: Visitor,
  placaInput?: string
): Promise<void> {
  const placa = cleanStr(placaInput || '', 20).toUpperCase() || visitor.placa;
  const batch = writeBatch(db);

  if (visitor.status === 'aguardando') {
    batch.update(doc(db, 'visitors', visitor.id), {
      status: 'dentro',
      entradaEm: serverTimestamp(),
      placa,
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'terceiro',
      'Entrada de Terceiro Liberada',
      `${visitor.nome} (${visitor.empresa})`,
      `${placa ? `Veículo ${placa} · ` : ''}Responsável: ${visitor.responsavel}`,
      user
    );
  } else if (visitor.status === 'dentro') {
    batch.update(doc(db, 'visitors', visitor.id), {
      status: 'saiu',
      saidaEm: serverTimestamp(),
      placa,
      updatedAt: serverTimestamp(),
    });
    addAuditEntryToBatch(
      batch,
      'terceiro',
      'Saída de Terceiro Registrada',
      `${visitor.nome} (${visitor.empresa})`,
      `${placa ? `Veículo ${placa} · ` : ''}Visita concluída`,
      user
    );
  } else {
    throw new Error('Este visitante já teve saída registrada.');
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `visitors/${visitor.id}`);
  }
}

export async function createWalkinVisitorGateFs(
  user: AuthUser,
  existingVisitors: Visitor[],
  input: {
    nome: string;
    documento: string;
    empresa: string;
    motivo: string;
    responsavel: string;
    placa: string;
  }
): Promise<void> {
  const nome = cleanStr(input.nome, 100);
  const documento = cleanStr(input.documento, 30);
  const empresa = cleanStr(input.empresa, 100);
  const motivo = cleanStr(input.motivo, 140);
  const responsavel = cleanStr(input.responsavel, 100) || 'Portaria / Recepção';
  const placa = cleanStr(input.placa, 20).toUpperCase();

  if (nome.length < 2 || documento.length < 3 || empresa.length < 2 || motivo.length < 2) {
    throw new Error('Informe nome, documento (mín. 3 caracteres), empresa e motivo da entrada.');
  }

  const qrCode = nextCode(
    'VIS',
    existingVisitors.map((v) => v.qrCode),
    4001
  );
  const visId = makeDocId('vis');

  const batch = writeBatch(db);
  batch.set(doc(db, 'visitors', visId), {
    qrCode,
    nome,
    documento,
    empresa,
    motivo,
    responsavel,
    placa,
    dataPrevista: 'Entrada Avulsa',
    status: 'dentro',
    entradaEm: serverTimestamp(),
    saidaEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'terceiro',
    'Entrada Avulsa de Terceiro',
    `${nome} (${empresa})`,
    `${placa ? `Veículo ${placa} · ` : ''}Motivo: ${motivo} · Responsável: ${responsavel}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `visitors/${visId}`);
  }
}

export async function releasePartGateFs(
  user: AuthUser,
  part: PartRelease,
  payload: { placaTransporte: string; observacaoPortaria: string }
): Promise<void> {
  if (part.status === 'liberado') {
    throw new Error('Esta carga/NF já foi conferida e liberada.');
  }
  const placaTransporte = cleanStr(payload.placaTransporte, 20).toUpperCase();
  const observacaoPortaria =
    cleanStr(payload.observacaoPortaria, 160) || 'Conferência física aprovada na guarita';

  const batch = writeBatch(db);
  batch.update(doc(db, 'parts', part.id), {
    status: 'liberado',
    liberadoEm: serverTimestamp(),
    conferidoPor: cleanStr(user.nome, 100) || 'Porteiro',
    placaTransporte: placaTransporte || null,
    observacaoPortaria,
    updatedAt: serverTimestamp(),
  });
  addAuditEntryToBatch(
    batch,
    'peca',
    'Carga / Peça Liberada na Portaria',
    `${part.nf} · ${part.descricao}`,
    `${placaTransporte ? `Veículo ${placaTransporte} · ` : ''}${observacaoPortaria}`,
    user
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parts/${part.id}`);
  }
}

export async function seedDemoDataFs(user: AuthUser): Promise<void> {
  const sentinelRef = doc(db, 'system', 'seed_status');
  let sentinelSnap;
  try {
    sentinelSnap = await getDoc(sentinelRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'system/seed_status');
  }

  if (sentinelSnap.exists()) {
    throw new Error('Os dados de demonstração já foram carregados anteriormente.');
  }

  // Strictly <= 10 documents written in a single atomic batch guarded by system/seed_status
  const batch = writeBatch(db);

  batch.set(doc(db, 'employees', 'emp-seed-1'), {
    qrCode: 'FUNC-1001',
    nome: 'Marcos Vinícius Oliveira',
    cpf: '31415926501',
    matricula: 'MAT-0412',
    cargo: 'Operador de Escavadeira Hidráulica',
    setor: 'Operação de Máquinas e Frota',
    turno: '07:00 - 17:00',
    status: 'fora',
    ultimoRegistroEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'employees', 'emp-seed-2'), {
    qrCode: 'FUNC-1002',
    nome: 'Juliana Ferreira Costa',
    cpf: '41258963202',
    matricula: 'MAT-0287',
    cargo: 'Engenheiro / Técnico de Segurança (SESMT)',
    setor: 'Engenharia, Segurança e Apoio',
    turno: '08:00 - 18:00',
    status: 'fora',
    ultimoRegistroEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'employees', 'emp-seed-3'), {
    qrCode: 'FUNC-1003',
    nome: 'Tiago Henrique Santos',
    cpf: '51987412303',
    matricula: 'MAT-0509',
    cargo: 'Mecânico Diesel',
    setor: 'Manutenção e Oficina',
    turno: '07:00 - 17:00',
    status: 'fora',
    ultimoRegistroEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'machines', 'maq-seed-1'), {
    qrCode: 'MAQ-2001',
    codigo: 'PAT-ESC-01',
    nome: 'Caterpillar (CAT) - Escavadeira 320D',
    placa: 'Série CAT320-8841',
    categoria: 'Maquinário Pesado / Linha Amarela',
    marca: 'Caterpillar (CAT)',
    obraPadrao: 'Obra Rodovia Norte km 42',
    horimetro: '4.820 h',
    status: 'patio',
    motoristaAtual: null,
    destinoAtual: null,
    ultimoMovimentoEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'machines', 'maq-seed-2'), {
    qrCode: 'MAQ-2002',
    codigo: 'PAT-CAM-07',
    nome: 'Volvo Trucks - FMX 6x4',
    placa: 'RTY-4E82',
    categoria: 'Caminhões, Ônibus e Implementos',
    marca: 'Volvo Trucks',
    obraPadrao: 'Pátio Central / Pedreira Sul',
    horimetro: '142.310 km',
    status: 'patio',
    motoristaAtual: null,
    destinoAtual: null,
    ultimoMovimentoEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'parts', 'pec-seed-1'), {
    qrCode: 'PEC-3001',
    nf: 'NF-004.892',
    descricao: 'Kit Filtros & Mangueiras Hidráulicas CAT 320D',
    quantidade: '4 caixas lacradas',
    destino: 'Obra Rodovia Norte km 42',
    autorizadoPor: cleanStr(user.nome, 100) || 'Administração',
    observacao: 'Entregar ao encarregado de manutenção em campo',
    status: 'pendente',
    criadoEm: serverTimestamp(),
    liberadoEm: null,
    conferidoPor: null,
    placaTransporte: null,
    observacaoPortaria: null,
    createdBy: user.id,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'parts', 'pec-seed-2'), {
    qrCode: 'PEC-3002',
    nf: 'NF-004.895',
    descricao: 'Bomba Injetora Diesel Bosch + Jogo de Vedações',
    quantidade: '1 volume (Caixa madeira)',
    destino: 'Retífica Autorizada Sul',
    autorizadoPor: cleanStr(user.nome, 100) || 'Administração',
    observacao: 'Envio para garantia — exigir assinatura do motorista',
    status: 'pendente',
    criadoEm: serverTimestamp(),
    liberadoEm: null,
    conferidoPor: null,
    placaTransporte: null,
    observacaoPortaria: null,
    createdBy: user.id,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'visitors', 'vis-seed-1'), {
    qrCode: 'VIS-4001',
    nome: 'André Luiz Barbosa',
    documento: '45678912300',
    empresa: 'TecnoDiesel Serviços Ltda',
    motivo: 'Calibração de bicos injetores na Oficina Central',
    responsavel: 'Tiago Henrique Santos',
    placa: 'FGH-2C91',
    dataPrevista: 'Hoje · 09:30',
    status: 'aguardando',
    entradaEm: null,
    saidaEm: null,
    createdBy: user.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  addAuditEntryToBatch(
    batch,
    'guarita',
    'Base Inicial Carregada',
    'Registros de Demonstração',
    'Colaboradores, frota, NF e terceiro iniciais gravados no Firestore',
    user
  );

  batch.set(sentinelRef, {
    seeded: true,
    seededBy: user.id,
    seededAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system/seed_status');
  }
}
