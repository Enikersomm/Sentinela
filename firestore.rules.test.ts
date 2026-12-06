// Payload-First Security TDD Test Suite for Sentinela Firestore Rules
// Verifies that all 12 "Dirty Dozen" adversarial payloads fail with PERMISSION_DENIED.
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, serverTimestamp, setDoc, updateDoc, deleteDoc, Timestamp } from 'firebase/firestore';
import fs from 'node:fs';

let testEnv: RulesTestEnvironment;

const ADMIN_EMAIL = 'connectaaioguiacomercial@gmail.com';
const PORTEIRO_UID = 'guard-uid-1';
const INTRUDER_UID = 'intruder-uid-9';

export async function runDirtyDozenSuite() {
  testEnv = await initializeTestEnvironment({
    projectId: 'sentinela-controle-de-acesso',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  const adminCtx = testEnv.authenticatedContext('admin-uid-1', {
    email: ADMIN_EMAIL,
    email_verified: true,
  });
  const unverifiedAdminCtx = testEnv.authenticatedContext('spoof-uid', {
    email: ADMIN_EMAIL,
    email_verified: false,
  });
  const porteiroCtx = testEnv.authenticatedContext(PORTEIRO_UID, {
    email: 'porteiro@empresa.com',
    email_verified: true,
  });
  const intruderCtx = testEnv.authenticatedContext(INTRUDER_UID, {
    email: 'intruso@externo.com',
    email_verified: true,
  });

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();
    await setDoc(doc(db, 'operators', PORTEIRO_UID), {
      uid: PORTEIRO_UID,
      nome: 'Carlos Porteiro',
      email: 'porteiro@empresa.com',
      cpf: '22222222222',
      role: 'porteiro',
      ativo: true,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'operators', 'inactive-guard'), {
      uid: 'inactive-guard',
      nome: 'Guarda Inativo',
      email: 'inativo@empresa.com',
      cpf: '99999999999',
      role: 'porteiro',
      ativo: false,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'employees', 'emp-1'), {
      qrCode: 'FUNC-1001',
      nome: 'Marcos Silva',
      cpf: '31415926501',
      matricula: 'MAT-0412',
      cargo: 'Operador de Escavadeira Hidráulica',
      setor: 'Terraplanagem',
      turno: '07:00 - 17:00',
      status: 'fora',
      ultimoRegistroEm: null,
      createdBy: 'admin-uid-1',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'parts', 'pec-done'), {
      qrCode: 'PEC-3003',
      nf: 'NF-004.880',
      descricao: 'Conjunto Pneus',
      quantidade: '4 un',
      destino: 'Borracharia',
      autorizadoPor: 'Admin',
      observacao: '',
      status: 'liberado',
      criadoEm: now,
      liberadoEm: now,
      conferidoPor: 'Carlos Porteiro',
      placaTransporte: 'JKL-7B22',
      observacaoPortaria: 'OK',
      createdBy: 'admin-uid-1',
      updatedAt: now,
    });
    await setDoc(doc(db, 'visitors', 'vis-wait'), {
      qrCode: 'VIS-4001',
      nome: 'Andre Barbosa',
      documento: '45678912300',
      empresa: 'TecnoDiesel',
      motivo: 'Manutencao',
      responsavel: 'Tiago',
      placa: 'FGH-2C91',
      dataPrevista: 'Hoje',
      status: 'aguardando',
      entradaEm: null,
      saidaEm: null,
      createdBy: 'admin-uid-1',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'audit_logs', 'log-1'), {
      timestamp: now,
      categoria: 'guarita',
      acao: 'Teste',
      alvo: 'Sistema',
      detalhes: 'Log inicial',
      operadorId: 'admin-uid-1',
      operadorNome: 'Admin',
      operadorRole: 'admin',
    });
  });

  // 1. Self-Promotion Admin
  await assertFails(
    setDoc(doc(intruderCtx.firestore(), 'operators', INTRUDER_UID), {
      uid: INTRUDER_UID,
      nome: 'Intruso',
      email: 'intruso@externo.com',
      cpf: '',
      role: 'admin',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 2. Unverified Admin Email Spoof
  await assertFails(
    setDoc(doc(unverifiedAdminCtx.firestore(), 'operators', 'spoof-uid'), {
      uid: 'spoof-uid',
      nome: 'Spoof',
      email: ADMIN_EMAIL,
      cpf: '',
      role: 'admin',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 3. Shadow Ghost Field Injection
  await assertFails(
    updateDoc(doc(porteiroCtx.firestore(), 'employees', 'emp-1'), {
      status: 'dentro',
      ultimoRegistroEm: serverTimestamp(),
      updatedAt: serverTimestamp(),
      isAdminBypass: true,
    })
  );

  // 4. Deactivated Guard Operation
  const inactiveCtx = testEnv.authenticatedContext('inactive-guard', {
    email: 'inativo@empresa.com',
    email_verified: true,
  });
  await assertFails(getDocs(collection(inactiveCtx.firestore(), 'employees')));

  // 5. Audit Log Tampering / Deletion (even by Admin)
  await assertFails(deleteDoc(doc(adminCtx.firestore(), 'audit_logs', 'log-1')));
  await assertFails(
    updateDoc(doc(adminCtx.firestore(), 'audit_logs', 'log-1'), { acao: 'Alterado' })
  );

  // 6. Audit Log Identity Spoofing
  await assertFails(
    setDoc(doc(porteiroCtx.firestore(), 'audit_logs', 'log-spoof'), {
      timestamp: serverTimestamp(),
      categoria: 'guarita',
      acao: 'Spoof',
      alvo: 'Alvo',
      detalhes: 'Detalhes',
      operadorId: 'admin-uid-1',
      operadorNome: 'Admin',
      operadorRole: 'admin',
    })
  );

  // 7. Part Release Terminal Lock Bypass
  await assertFails(
    updateDoc(doc(porteiroCtx.firestore(), 'parts', 'pec-done'), {
      status: 'pendente',
      updatedAt: serverTimestamp(),
    })
  );

  // 8. Visitor State Shortcutting (aguardando -> saiu skipping dentro)
  await assertFails(
    updateDoc(doc(porteiroCtx.firestore(), 'visitors', 'vis-wait'), {
      status: 'saiu',
      saidaEm: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 9. Client Timestamp Forgery
  await assertFails(
    setDoc(doc(adminCtx.firestore(), 'employees', 'emp-backdate'), {
      qrCode: 'FUNC-9999',
      nome: 'Backdate',
      cpf: '12345678901',
      matricula: 'MAT-9999',
      cargo: 'Operador',
      setor: 'Patio',
      turno: '07:00 - 17:00',
      status: 'fora',
      ultimoRegistroEm: null,
      createdBy: 'admin-uid-1',
      createdAt: Timestamp.fromDate(new Date('2020-01-01T00:00:00Z')),
      updatedAt: serverTimestamp(),
    })
  );

  // 10. ID Poisoning / Resource Exhaustion
  await assertFails(
    setDoc(doc(adminCtx.firestore(), 'employees', 'invalid@id!'), {
      qrCode: 'FUNC-1002',
      nome: 'Valid Name',
      cpf: '12345678901',
      matricula: 'MAT-1002',
      cargo: 'Operador',
      setor: 'Patio',
      turno: '07:00 - 17:00',
      status: 'fora',
      ultimoRegistroEm: null,
      createdBy: 'admin-uid-1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 11. PII Cross-User Snooping
  await assertFails(getDoc(doc(porteiroCtx.firestore(), 'operators', 'inactive-guard')));

  // 12. Privilege Escalation via Fleet Update
  await assertFails(
    updateDoc(doc(porteiroCtx.firestore(), 'machines', 'maq-1'), {
      qrCode: 'MAQ-9999',
      updatedAt: serverTimestamp(),
    })
  );

  // Positive control check
  await assertSucceeds(
    updateDoc(doc(porteiroCtx.firestore(), 'employees', 'emp-1'), {
      status: 'dentro',
      ultimoRegistroEm: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await testEnv.cleanup();
}
