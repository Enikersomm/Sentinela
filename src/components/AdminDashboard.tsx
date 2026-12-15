import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  Activity,
  Building2,
  Camera,
  CheckCircle2,
  Database,
  Download,
  FileText,
  HardHat,
  IdCard,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  Shield,
  Smartphone,
  Trash2,
  Truck,
  User,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AppStatePayload,
  AuditCategory,
  AuthUser,
  Employee,
  Machine,
  OperatorInvite,
  OperatorRecord,
  PartRelease,
  PartReleaseItem,
  Visitor,
} from '../types';
import {
  createEmployeeFs,
  createMachineFs,
  createOperatorInviteFs,
  createOperatorWithCredentialsFs,
  createPartReleaseFs,
  createVisitorFs,
  deleteEmployeeFs,
  deleteMachineFs,
  deleteOperatorFs,
  deleteOperatorInviteFs,
  deletePartReleaseFs,
  deleteVisitorFs,
  nextNfNumber,
  releaseMachineFromWorkshopFs,
  saveCompanyBrandingFs,
  seedDemoDataFs,
  toggleOperatorActiveFs,
  updateEmployeeFs,
  updateMachineFs,
  updateOperatorFs,
  updateOperatorInviteFs,
  updatePartReleaseFs,
  updateVisitorFs,
} from '../lib/firestoreService';
import { formatCpf, formatDateTime, formatTime } from '../lib/format';
import {
  getSystemRoleForCargo,
  getTipoPatrimonioByCategoria,
  getTipoPatrimonioFromMachine,
  LISTA_PROFISSOES,
  MARCAS_FROTA,
  TIPOS_FROTA,
} from '../constants/catalogs';
import type { PatrimonioTipo } from '../constants/catalogs';
import QRCode from 'qrcode';
import { compressPhoto3x4ToDataUrl } from '../lib/photo3x4';
import { QrCodeImage } from './QrCodeImage';
import { PWAInstallButton } from './PWAInstallButton';
import { Camera3x4Modal } from './Camera3x4Modal';
import { NfDocumentModal } from './NfDocumentModal';

type AdminTab =
  | 'monitor'
  | 'funcionarios'
  | 'maquinas'
  | 'pecas'
  | 'visitantes'
  | 'operadores';

interface AdminDashboardProps {
  user: AuthUser;
  state: AppStatePayload;
  onFatalError: (err: Error) => void;
  onLogout: () => void;
}

function isStructuredFirestoreError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  try {
    const parsed = JSON.parse(err.message) as { operationType?: string; error?: string };
    return Boolean(parsed && parsed.operationType && parsed.error);
  } catch {
    return false;
  }
}

async function compressLogoToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });

    const maxW = 360;
    const maxH = 160;
    const scale = Math.min(1, maxW / img.width, maxH / img.height);
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Navegador sem suporte a processamento de imagem.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const pngDataUrl = canvas.toDataURL('image/png');
    if (pngDataUrl.length <= 160000) {
      return pngDataUrl;
    }

    const webpDataUrl = canvas.toDataURL('image/webp', 0.86);
    if (webpDataUrl.length <= 160000) {
      return webpDataUrl;
    }

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (jpegDataUrl.length <= 160000) {
      return jpegDataUrl;
    }

    throw new Error('A logo selecionada é muito pesada mesmo após compressão. Use outra imagem.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem para o crachá.'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

const DEFAULT_TAG_LOGO_SRC =
  '/assets/aistudio/47494c18-77e2-4d3c-8269-76ab7163c820_82364f6d.png';

async function downloadBadgePng(
  badge: {
    title: string;
    subtitle: string;
    code: string;
    details: string[];
    isTag?: boolean;
    photoBase64?: string;
  },
  branding: { nome: string; logoBase64: string },
): Promise<void> {
  if (badge.isTag) {
    const width = 800;
    const pad = 56;
    const maxLogoW = 520;
    const maxLogoH = 160;
    const qrSize = 620;
    const gap = 36;

    let logoImg: HTMLImageElement | null = null;
    const logoSrc = branding.logoBase64 || DEFAULT_TAG_LOGO_SRC;
    try {
      logoImg = await loadImage(logoSrc);
    } catch {
      if (logoSrc !== DEFAULT_TAG_LOGO_SRC) {
        try {
          logoImg = await loadImage(DEFAULT_TAG_LOGO_SRC);
        } catch {
          logoImg = null;
        }
      }
    }

    const qrDataUrl = await QRCode.toDataURL(badge.code, {
      width: 720,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    const qrImg = await loadImage(qrDataUrl);

    let drawLogoW = 0;
    let drawLogoH = 0;
    if (logoImg) {
      const scale = Math.min(1, maxLogoW / logoImg.width, maxLogoH / logoImg.height);
      drawLogoW = logoImg.width * scale;
      drawLogoH = logoImg.height * scale;
    }

    const height =
      pad +
      (logoImg ? drawLogoH + gap : 0) +
      qrSize +
      pad;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Navegador sem suporte a geração de imagem PNG.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    let cursorY = pad;
    if (logoImg) {
      ctx.drawImage(
        logoImg,
        (width - drawLogoW) / 2,
        cursorY,
        drawLogoW,
        drawLogoH,
      );
      cursorY += drawLogoH + gap;
    }

    ctx.drawImage(qrImg, (width - qrSize) / 2, cursorY, qrSize, qrSize);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), 'image/png'),
    );
    if (!blob) {
      throw new Error('Não foi possível gerar o arquivo PNG da tag.');
    }

    const safeSlug = badge.code.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'tag';
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `tag-adesivo-${safeSlug}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return;
  }

  const width = 760;
  const padOuter = 36;
  const cardWidth = width - padOuter * 2;
  const textMaxW = cardWidth - 88;

  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  if (!tempCtx) {
    throw new Error('Navegador sem suporte a geração de imagem PNG.');
  }

  let logoImg: HTMLImageElement | null = null;
  if (branding.logoBase64) {
    try {
      logoImg = await loadImage(branding.logoBase64);
    } catch {
      logoImg = null;
    }
  }

  let photoImg: HTMLImageElement | null = null;
  if (badge.photoBase64) {
    try {
      photoImg = await loadImage(badge.photoBase64);
    } catch {
      photoImg = null;
    }
  }

  const qrDataUrl = await QRCode.toDataURL(badge.code, {
    width: 420,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  const qrImg = await loadImage(qrDataUrl);

  tempCtx.font = '800 32px Inter, system-ui, -apple-system, sans-serif';
  const titleLines = wrapCanvasText(tempCtx, badge.title, textMaxW);
  tempCtx.font = '500 22px Inter, system-ui, -apple-system, sans-serif';
  const subtitleLines = wrapCanvasText(tempCtx, badge.subtitle, textMaxW);
  tempCtx.font = '500 20px Inter, system-ui, -apple-system, sans-serif';
  const detailLines = badge.details.flatMap((line) => wrapCanvasText(tempCtx, line, textMaxW));

  const headerBoxHeight = logoImg ? 156 : 74;
  const photoBoxW = 150;
  const photoBoxH = 200;
  const photoSectionHeight = photoImg ? photoBoxH + 24 : 0;
  const qrBoxSize = 360;
  const cardHeight =
    36 + // top pad
    headerBoxHeight +
    28 +
    photoSectionHeight +
    titleLines.length * 40 +
    8 +
    subtitleLines.length * 30 +
    24 +
    qrBoxSize +
    24 +
    34 + // code
    24 +
    1 + // divider
    24 +
    detailLines.length * 30 +
    36 + // footer
    28;

  const height = cardHeight + padOuter * 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Navegador sem suporte a geração de imagem PNG.');
  }

  // Outer backdrop
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent bar inside outer frame
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(0, 0, width, 10);

  // Main white badge card
  drawRoundedRect(ctx, padOuter, padOuter, cardWidth, cardHeight, 24);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();

  let cursorY = padOuter + 32;

  // Client company branding header box
  const headerX = padOuter + 32;
  const headerW = cardWidth - 64;
  drawRoundedRect(ctx, headerX, cursorY, headerW, headerBoxHeight, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  if (logoImg) {
    const maxLogoW = 320;
    const maxLogoH = 88;
    const scale = Math.min(1, maxLogoW / logoImg.width, maxLogoH / logoImg.height);
    const drawW = logoImg.width * scale;
    const drawH = logoImg.height * scale;
    ctx.drawImage(
      logoImg,
      width / 2 - drawW / 2,
      cursorY + 18 + (maxLogoH - drawH) / 2,
      drawW,
      drawH,
    );
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 20px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      (branding.nome || 'IDENTIFICAÇÃO FUNCIONAL').toUpperCase(),
      width / 2,
      cursorY + headerBoxHeight - 24,
      headerW - 32,
    );
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 22px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      (branding.nome || 'IDENTIFICAÇÃO FUNCIONAL').toUpperCase(),
      width / 2,
      cursorY + headerBoxHeight / 2,
      headerW - 32,
    );
  }

  cursorY += headerBoxHeight + 28;

  // Optional 3x4 Portrait Photo
  if (photoImg) {
    const photoX = width / 2 - photoBoxW / 2;
    drawRoundedRect(ctx, photoX - 4, cursorY - 4, photoBoxW + 8, photoBoxH + 8, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, photoX, cursorY, photoBoxW, photoBoxH, 10);
    ctx.clip();
    const scale = Math.max(photoBoxW / photoImg.width, photoBoxH / photoImg.height);
    const drawW = photoImg.width * scale;
    const drawH = photoImg.height * scale;
    ctx.drawImage(
      photoImg,
      photoX + (photoBoxW - drawW) / 2,
      cursorY + (photoBoxH - drawH) / 2,
      drawW,
      drawH,
    );
    ctx.restore();

    cursorY += photoBoxH + 24;
  }

  // Title
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 32px Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, cursorY, textMaxW);
    cursorY += 40;
  }

  cursorY += 6;

  // Subtitle
  ctx.fillStyle = '#475569';
  ctx.font = '500 22px Inter, system-ui, -apple-system, sans-serif';
  for (const line of subtitleLines) {
    ctx.fillText(line, width / 2, cursorY, textMaxW);
    cursorY += 30;
  }

  cursorY += 22;

  // QR Container
  const qrX = width / 2 - qrBoxSize / 2;
  drawRoundedRect(ctx, qrX, cursorY, qrBoxSize, qrBoxSize, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();
  ctx.drawImage(qrImg, qrX + 12, cursorY + 12, qrBoxSize - 24, qrBoxSize - 24);

  cursorY += qrBoxSize + 24;

  // Code
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(badge.code, width / 2, cursorY, textMaxW);

  cursorY += 42;

  // Divider
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padOuter + 44, cursorY);
  ctx.lineTo(width - padOuter - 44, cursorY);
  ctx.stroke();

  cursorY += 22;

  // Details
  ctx.fillStyle = '#334155';
  ctx.font = '500 20px Inter, system-ui, -apple-system, sans-serif';
  for (const line of detailLines) {
    ctx.fillText(line, width / 2, cursorY, textMaxW);
    cursorY += 30;
  }

  cursorY += 12;

  // Subtle footer
  ctx.fillStyle = '#64748b';
  ctx.font = '700 15px Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText('SENTINELA • CREDENCIAL DE CONTROLE DE ACESSO', width / 2, cursorY, textMaxW);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), 'image/png'),
  );
  if (!blob) {
    throw new Error('Não foi possível gerar o arquivo PNG do crachá.');
  }

  const safeSlug = badge.code.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'credencial';
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = `cracha-${safeSlug}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  funcionario: 'Funcionário',
  frota: 'Frota & Obra',
  terceiro: 'Terceiro',
  peca: 'Peças / NF',
  guarita: 'Guarita',
};

export function AdminDashboard({
  user,
  state,
  onFatalError,
  onLogout,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('monitor');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Company branding (client logo & name on badges)
  const [companyNome, setCompanyNome] = useState(state.companyBranding.nome);
  const [companyNomeDirty, setCompanyNomeDirty] = useState(false);

  useEffect(() => {
    if (!companyNomeDirty) {
      setCompanyNome(state.companyBranding.nome);
    }
  }, [state.companyBranding.nome, companyNomeDirty]);

  // Monitor filters
  const [logSearch, setLogSearch] = useState('');
  const [logCategory, setLogCategory] = useState<'todos' | AuditCategory>('todos');

  // Employee form & QR modal
  const [empSearch, setEmpSearch] = useState('');
  const [customCargoMode, setCustomCargoMode] = useState(false);
  const [empForm, setEmpForm] = useState({
    nome: '',
    cpf: '',
    matricula: '',
    telefone: '',
    foto3x4: '',
    cargo: '',
    setor: '',
    turno: '07:00 - 17:00',
  });
  const [empAccessForm, setEmpAccessForm] = useState({
    enabled: true,
    email: '',
    senha: '',
    role: 'porteiro' as 'porteiro' | 'admin',
  });
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [editCustomCargoMode, setEditCustomCargoMode] = useState(false);
  const [editEmpForm, setEditEmpForm] = useState({
    nome: '',
    cpf: '',
    matricula: '',
    telefone: '',
    foto3x4: '',
    cargo: '',
    setor: '',
    turno: '07:00 - 17:00',
  });
  const [editEmpAccessForm, setEditEmpAccessForm] = useState({
    enabled: false,
    email: '',
    senha: '',
    role: 'porteiro' as 'porteiro' | 'admin',
  });
  const [deletingEmployee, setDeletingEmployee] = useState<Employee | null>(null);
  const [photoCameraTarget, setPhotoCameraTarget] = useState<'create' | 'edit' | null>(null);
  const [badgeModal, setBadgeModal] = useState<{
    title: string;
    subtitle: string;
    code: string;
    details: string[];
    isEmployee?: boolean;
    isTag?: boolean;
    photoBase64?: string;
  } | null>(null);
  const [downloadingBadgePng, setDownloadingBadgePng] = useState(false);

  // Machine form
  const [maqSearch, setMaqSearch] = useState('');
  const [maqForm, setMaqForm] = useState({
    tipo: 'maquina' as PatrimonioTipo,
    modoManual: false,
    tipoEquipamento: '',
    tipoEquipamentoManual: '',
    codigo: '',
    marca: '',
    marcaManual: '',
    modelo: '',
    placa: '',
    horimetro: '',
    obraPadrao: '',
    responsavel: '',
  });
  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [editMaqForm, setEditMaqForm] = useState({
    tipo: 'maquina' as PatrimonioTipo,
    modoManual: false,
    tipoEquipamento: '',
    tipoEquipamentoManual: '',
    codigo: '',
    marca: '',
    marcaManual: '',
    modelo: '',
    placa: '',
    horimetro: '',
    obraPadrao: '',
    responsavel: '',
  });
  const [deletingMachine, setDeletingMachine] = useState<Machine | null>(null);

  // Parts / NF generator form
  const [partSearch, setPartSearch] = useState('');
  const [partForm, setPartForm] = useState({
    nf: '',
    tipoMaterial: 'Peças e Acessórios',
    responsavelRetirada: '',
    documentoResponsavel: '',
    destino: '',
    observacao: '',
  });
  const [partItems, setPartItems] = useState<PartReleaseItem[]>([
    { categoria: 'Peça', codigo: '', descricao: '', quantidade: '1 un' },
  ]);
  const [nfModalPart, setNfModalPart] = useState<PartRelease | null>(null);
  const [editingPart, setEditingPart] = useState<PartRelease | null>(null);
  const [editPartForm, setEditPartForm] = useState({
    nf: '',
    tipoMaterial: 'Peças e Acessórios',
    responsavelRetirada: '',
    documentoResponsavel: '',
    destino: '',
    observacao: '',
  });
  const [editPartItems, setEditPartItems] = useState<PartReleaseItem[]>([]);
  const [deletingPart, setDeletingPart] = useState<PartRelease | null>(null);

  // Visitors form
  const [visSearch, setVisSearch] = useState('');
  const [visForm, setVisForm] = useState({
    nome: '',
    documento: '',
    empresa: '',
    motivo: '',
    responsavel: '',
    placa: '',
    dataPrevista: 'Hoje',
  });
  const [editingVisitor, setEditingVisitor] = useState<Visitor | null>(null);
  const [editVisForm, setEditVisForm] = useState({
    nome: '',
    documento: '',
    empresa: '',
    motivo: '',
    responsavel: '',
    placa: '',
    dataPrevista: 'Hoje',
  });
  const [deletingVisitor, setDeletingVisitor] = useState<Visitor | null>(null);

  // Operators form (Credentials or Google Invite)
  const [opAuthMethod, setOpAuthMethod] = useState<'credentials' | 'google'>('credentials');
  const [opForm, setOpForm] = useState({
    nome: '',
    email: '',
    cpf: '',
    senha: '',
    role: 'porteiro' as 'admin' | 'porteiro',
  });
  const [editingOperator, setEditingOperator] = useState<OperatorRecord | null>(null);
  const [editOpForm, setEditOpForm] = useState({
    nome: '',
    cpf: '',
    role: 'porteiro' as 'admin' | 'porteiro',
  });
  const [deletingOperator, setDeletingOperator] = useState<OperatorRecord | null>(null);
  const [editingInvite, setEditingInvite] = useState<OperatorInvite | null>(null);
  const [editInvForm, setEditInvForm] = useState({
    nome: '',
    cpf: '',
    role: 'porteiro' as 'admin' | 'porteiro',
  });
  const [deletingInvite, setDeletingInvite] = useState<OperatorInvite | null>(null);

  const stats = useMemo(() => {
    const funcDentro = state.employees.filter((e) => e.status === 'dentro').length;
    const maqFora = state.machines.filter((m) => m.status === 'obra').length;
    const maqPatio = state.machines.length - maqFora;
    const visDentro = state.visitors.filter((v) => v.status === 'dentro').length;
    const visAguardando = state.visitors.filter((v) => v.status === 'aguardando').length;
    const pecasLiberadas = state.parts.filter((p) => p.status === 'liberado').length;
    const pecasPendentes = state.parts.filter((p) => p.status === 'pendente').length;
    return {
      funcDentro,
      funcTotal: state.employees.length,
      maqFora,
      maqPatio,
      visDentro,
      visAguardando,
      pecasLiberadas,
      pecasPendentes,
    };
  }, [state]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return state.auditLogs.filter((log) => {
      if (logCategory !== 'todos' && log.categoria !== logCategory) return false;
      if (!q) return true;
      return (
        log.acao.toLowerCase().includes(q) ||
        log.alvo.toLowerCase().includes(q) ||
        log.detalhes.toLowerCase().includes(q) ||
        log.operadorNome.toLowerCase().includes(q)
      );
    });
  }, [state.auditLogs, logSearch, logCategory]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return state.employees;
    return state.employees.filter(
      (e) =>
        e.nome.toLowerCase().includes(q) ||
        e.qrCode.toLowerCase().includes(q) ||
        e.matricula.toLowerCase().includes(q) ||
        e.setor.toLowerCase().includes(q)
    );
  }, [state.employees, empSearch]);

  const sortedEmployees = useMemo(
    () => [...state.employees].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [state.employees]
  );

  const filteredMachines = useMemo(() => {
    const q = maqSearch.trim().toLowerCase();
    if (!q) return state.machines;
    return state.machines.filter(
      (m) =>
        m.nome.toLowerCase().includes(q) ||
        m.codigo.toLowerCase().includes(q) ||
        m.placa.toLowerCase().includes(q) ||
        m.qrCode.toLowerCase().includes(q) ||
        (m.responsavel || '').toLowerCase().includes(q)
    );
  }, [state.machines, maqSearch]);

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    if (!q) return state.parts;
    return state.parts.filter(
      (p) =>
        p.nf.toLowerCase().includes(q) ||
        p.descricao.toLowerCase().includes(q) ||
        p.destino.toLowerCase().includes(q) ||
        p.qrCode.toLowerCase().includes(q) ||
        (p.responsavelRetirada || '').toLowerCase().includes(q) ||
        (p.tipoMaterial || '').toLowerCase().includes(q) ||
        (p.itens || []).some(
          (i) =>
            i.descricao.toLowerCase().includes(q) ||
            (i.codigo || '').toLowerCase().includes(q)
        )
    );
  }, [state.parts, partSearch]);

  const filteredVisitors = useMemo(() => {
    const q = visSearch.trim().toLowerCase();
    if (!q) return state.visitors;
    return state.visitors.filter(
      (v) =>
        v.nome.toLowerCase().includes(q) ||
        v.empresa.toLowerCase().includes(q) ||
        v.documento.toLowerCase().includes(q) ||
        v.qrCode.toLowerCase().includes(q)
    );
  }, [state.visitors, visSearch]);

  function notify(type: 'ok' | 'err', text: string) {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }

  function exportLogsCsv() {
    const header = ['Data/Hora', 'Categoria', 'Ação', 'Alvo', 'Detalhes', 'Operador', 'Perfil'];
    const rows = filteredLogs.map((l) => [
      formatDateTime(l.timestamp),
      CATEGORY_LABELS[l.categoria],
      l.acao,
      l.alvo,
      l.detalhes,
      l.operadorNome,
      l.operadorRole === 'admin' ? 'RH/Admin' : 'Porteiro',
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `auditoria-portaria-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleActionError(err: unknown, fallback: string) {
    if (isStructuredFirestoreError(err)) {
      onFatalError(err as Error);
      return;
    }
    notify('err', err instanceof Error ? err.message : fallback);
  }

  async function handleSeedDemoData() {
    setSubmitting(true);
    try {
      await seedDemoDataFs(user);
      notify('ok', 'Dados iniciais de demonstração carregados no Firestore.');
    } catch (err) {
      handleActionError(err, 'Erro ao carregar dados iniciais.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveCompanyName() {
    setSubmitting(true);
    try {
      const nomeFinal = companyNome.trim() || 'EMPRESA CONVENIADA';
      await saveCompanyBrandingFs(user, {
        nome: nomeFinal,
        logoBase64: state.companyBranding.logoBase64,
      });
      setCompanyNome(nomeFinal);
      setCompanyNomeDirty(false);
      notify('ok', 'Nome da empresa atualizado para os crachás!');
    } catch (err) {
      handleActionError(err, 'Erro ao salvar nome da empresa.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSubmitting(true);
    try {
      const logoBase64 = await compressLogoToDataUrl(file);
      const nomeFinal = companyNome.trim() || 'EMPRESA CONVENIADA';
      await saveCompanyBrandingFs(user, {
        nome: nomeFinal,
        logoBase64,
      });
      setCompanyNome(nomeFinal);
      setCompanyNomeDirty(false);
      notify('ok', 'Logo e nome da empresa atualizados para os crachás!');
    } catch (err) {
      handleActionError(err, 'Erro ao salvar logo da empresa.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveCompanyLogo() {
    setSubmitting(true);
    try {
      const nomeFinal = companyNome.trim() || state.companyBranding.nome || 'EMPRESA CONVENIADA';
      await saveCompanyBrandingFs(user, {
        nome: nomeFinal,
        logoBase64: '',
      });
      setCompanyNomeDirty(false);
      notify('ok', 'Logo removida dos crachás.');
    } catch (err) {
      handleActionError(err, 'Erro ao remover logo.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEmpPhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressPhoto3x4ToDataUrl(file);
      setEmpForm((prev) => ({ ...prev, foto3x4: dataUrl }));
      notify('ok', 'Foto 3x4 processada e pronta para o crachá.');
    } catch (err) {
      handleActionError(err, 'Erro ao processar foto 3x4.');
    }
  }

  async function handleEditEmpPhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressPhoto3x4ToDataUrl(file);
      setEditEmpForm((prev) => ({ ...prev, foto3x4: dataUrl }));
    } catch (err) {
      handleActionError(err, 'Erro ao processar foto 3x4.');
    }
  }

  async function handleCreateEmployee(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const eligibleRole = getSystemRoleForCargo(empForm.cargo);
      const shouldProvisionAccess = Boolean(eligibleRole && empAccessForm.enabled);

      await createEmployeeFs(
        user,
        state.employees,
        empForm,
        shouldProvisionAccess
          ? {
              existingOperators: state.operators,
              access: {
                enabled: true,
                email: empAccessForm.email,
                senha: empAccessForm.senha,
                role: empAccessForm.role,
              },
            }
          : undefined
      );
      setEmpForm({
        nome: '',
        cpf: '',
        matricula: '',
        telefone: '',
        foto3x4: '',
        cargo: '',
        setor: '',
        turno: '07:00 - 17:00',
      });
      setEmpAccessForm({ enabled: true, email: '', senha: '', role: 'porteiro' });
      setCustomCargoMode(false);
      notify(
        'ok',
        shouldProvisionAccess
          ? 'Funcionário cadastrado, crachá QR gerado e login de acesso liberado.'
          : 'Funcionário cadastrado e crachá QR Code gerado.'
      );
    } catch (err) {
      handleActionError(err, 'Erro ao cadastrar funcionário.');
    } finally {
      setSubmitting(false);
    }
  }

  function openEditEmployee(emp: Employee) {
    const knownCargos = Object.values(LISTA_PROFISSOES).flat();
    setEditCustomCargoMode(Boolean(emp.cargo && !knownCargos.includes(emp.cargo)));
    setEditEmpForm({
      nome: emp.nome,
      cpf: emp.cpf,
      matricula: emp.matricula,
      telefone: emp.telefone || '',
      foto3x4: emp.foto3x4 || '',
      cargo: emp.cargo,
      setor: emp.setor,
      turno: emp.turno || '07:00 - 17:00',
    });
    setEditEmpAccessForm({
      enabled: false,
      email: '',
      senha: '',
      role: getSystemRoleForCargo(emp.cargo) || 'porteiro',
    });
    setEditingEmployee(emp);
  }

  async function handleUpdateEmployee(e: FormEvent) {
    e.preventDefault();
    if (!editingEmployee) return;
    setSubmitting(true);
    try {
      const eligibleRole = getSystemRoleForCargo(editEmpForm.cargo);
      const existingOp = state.operators.find((op) => op.cpf && op.cpf === editEmpForm.cpf);
      const shouldProvisionAccess = Boolean(
        eligibleRole && !existingOp && editEmpAccessForm.enabled
      );

      await updateEmployeeFs(
        user,
        state.employees,
        editingEmployee,
        editEmpForm,
        shouldProvisionAccess
          ? {
              existingOperators: state.operators,
              access: {
                enabled: true,
                email: editEmpAccessForm.email,
                senha: editEmpAccessForm.senha,
                role: editEmpAccessForm.role,
              },
            }
          : undefined
      );
      const updatedName = editEmpForm.nome.trim() || editingEmployee.nome;
      setEditingEmployee(null);
      notify(
        'ok',
        shouldProvisionAccess
          ? `Cadastro de ${updatedName} atualizado e login de acesso criado.`
          : `Cadastro de ${updatedName} atualizado com sucesso.`
      );
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar funcionário.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteEmployee(emp: Employee) {
    setSubmitting(true);
    try {
      await deleteEmployeeFs(user, emp);
      setDeletingEmployee(null);
      notify('ok', `Cadastro de ${emp.nome} removido.`);
    } catch (err) {
      handleActionError(err, 'Erro ao remover funcionário.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateMachine(e: FormEvent) {
    e.preventDefault();
    const isManualTipo = maqForm.modoManual || maqForm.tipoEquipamento === '__manual__';
    const isManualMarca = maqForm.modoManual || maqForm.marca === '__manual__';

    const tipoEquipamentoEfetivo = (
      isManualTipo ? maqForm.tipoEquipamentoManual : maqForm.tipoEquipamento
    ).trim();
    const marcaSelecionada = (
      isManualMarca ? maqForm.marcaManual : maqForm.marca
    ).trim();
    const modeloDigitado = maqForm.modelo.trim();
    const codigoDigitado = maqForm.codigo.trim();

    if (codigoDigitado.length < 2) {
      notify('err', 'Informe o número de patrimônio/código (mínimo 2 caracteres).');
      return;
    }
    if (tipoEquipamentoEfetivo.length < 2) {
      notify('err', 'Informe o tipo de máquina ou veículo (mínimo 2 caracteres).');
      return;
    }
    if (modeloDigitado.length < 2) {
      notify('err', 'Informe o modelo ou nome do equipamento (mínimo 2 caracteres).');
      return;
    }

    setSubmitting(true);
    try {
      const brandGroup = Object.entries(MARCAS_FROTA).find(([, brands]) =>
        brands.includes(marcaSelecionada)
      )?.[0];

      const matchedCategory =
        maqForm.tipo === 'maquina'
          ? brandGroup && getTipoPatrimonioByCategoria(brandGroup) === 'maquina'
            ? brandGroup
            : 'Maquinário Pesado / Linha Amarela'
          : brandGroup && getTipoPatrimonioByCategoria(brandGroup) === 'frota'
          ? brandGroup
          : 'Caminhões, Ônibus e Implementos';

      const nomeEquipamento = marcaSelecionada
        ? `${marcaSelecionada} - ${modeloDigitado}`
        : modeloDigitado;

      const rawReading = maqForm.horimetro.trim();
      let formattedReading = rawReading;
      if (rawReading) {
        if (maqForm.tipo === 'maquina' && !/[a-zA-Z]/.test(rawReading)) {
          formattedReading = `${rawReading} h`;
        } else if (maqForm.tipo === 'frota' && !/[a-zA-Z]/.test(rawReading)) {
          formattedReading = `${rawReading} km`;
        }
      }

      await createMachineFs(user, state.machines, {
        codigo: codigoDigitado,
        nome: nomeEquipamento,
        placa: maqForm.tipo === 'frota' ? maqForm.placa : 'S/ Placa',
        categoria: tipoEquipamentoEfetivo || matchedCategory,
        marca: marcaSelecionada,
        responsavel: maqForm.responsavel,
        obraPadrao: maqForm.obraPadrao,
        horimetro: formattedReading,
      });
      setMaqForm({
        tipo: maqForm.tipo,
        modoManual: maqForm.modoManual,
        tipoEquipamento: '',
        tipoEquipamentoManual: '',
        codigo: '',
        marca: '',
        marcaManual: '',
        modelo: '',
        placa: '',
        horimetro: '',
        obraPadrao: '',
        responsavel: '',
      });
      notify(
        'ok',
        maqForm.tipo === 'maquina'
          ? 'Máquina adicionada ao patrimônio.'
          : 'Veículo adicionado à frota.'
      );
    } catch (err) {
      handleActionError(err, 'Erro ao cadastrar patrimônio.');
    } finally {
      setSubmitting(false);
    }
  }

  function openEditMachine(maq: Machine) {
    const knownTipos = Object.values(TIPOS_FROTA).flat();
    const knownMarcas = Object.values(MARCAS_FROTA).flat();
    const tipoPat = getTipoPatrimonioFromMachine(maq);
    const hasKnownTipo = knownTipos.includes(maq.categoria);
    const hasKnownMarca = Boolean(maq.marca && knownMarcas.includes(maq.marca));
    const prefix = maq.marca ? `${maq.marca} - ` : '';
    const modeloVal =
      prefix && maq.nome.startsWith(prefix) ? maq.nome.slice(prefix.length) : maq.nome;

    setEditMaqForm({
      tipo: tipoPat,
      modoManual: !hasKnownTipo || (Boolean(maq.marca) && !hasKnownMarca),
      tipoEquipamento: hasKnownTipo ? maq.categoria : '__manual__',
      tipoEquipamentoManual: hasKnownTipo ? '' : maq.categoria,
      codigo: maq.codigo,
      marca: hasKnownMarca ? maq.marca || '' : maq.marca ? '__manual__' : '',
      marcaManual: hasKnownMarca ? '' : maq.marca || '',
      modelo: modeloVal,
      placa: maq.placa === 'S/ Placa' ? '' : maq.placa,
      horimetro: maq.horimetro,
      obraPadrao: maq.obraPadrao,
      responsavel: maq.responsavel || '',
    });
    setEditingMachine(maq);
  }

  async function handleUpdateMachine(e: FormEvent) {
    e.preventDefault();
    if (!editingMachine) return;
    const isManualTipo = editMaqForm.modoManual || editMaqForm.tipoEquipamento === '__manual__';
    const isManualMarca = editMaqForm.modoManual || editMaqForm.marca === '__manual__';
    const tipoEquipamentoEfetivo = (
      isManualTipo ? editMaqForm.tipoEquipamentoManual : editMaqForm.tipoEquipamento
    ).trim();
    const marcaSelecionada = (
      isManualMarca ? editMaqForm.marcaManual : editMaqForm.marca
    ).trim();
    const modeloDigitado = editMaqForm.modelo.trim();
    const codigoDigitado = editMaqForm.codigo.trim();

    if (codigoDigitado.length < 2 || tipoEquipamentoEfetivo.length < 2 || modeloDigitado.length < 2) {
      notify('err', 'Preencha patrimônio/código, tipo e modelo (mínimo 2 caracteres).');
      return;
    }

    setSubmitting(true);
    try {
      const nomeEquipamento = marcaSelecionada
        ? `${marcaSelecionada} - ${modeloDigitado}`
        : modeloDigitado;
      const rawReading = editMaqForm.horimetro.trim();
      let formattedReading = rawReading;
      if (rawReading) {
        if (editMaqForm.tipo === 'maquina' && !/[a-zA-Z]/.test(rawReading)) {
          formattedReading = `${rawReading} h`;
        } else if (editMaqForm.tipo === 'frota' && !/[a-zA-Z]/.test(rawReading)) {
          formattedReading = `${rawReading} km`;
        }
      }

      await updateMachineFs(user, state.machines, editingMachine, {
        codigo: codigoDigitado,
        nome: nomeEquipamento,
        placa: editMaqForm.tipo === 'frota' ? editMaqForm.placa : 'S/ Placa',
        categoria: tipoEquipamentoEfetivo,
        marca: marcaSelecionada,
        responsavel: editMaqForm.responsavel,
        obraPadrao: editMaqForm.obraPadrao,
        horimetro: formattedReading,
      });
      setEditingMachine(null);
      notify('ok', `Cadastro de ${codigoDigitado.toUpperCase()} atualizado com sucesso.`);
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar equipamento.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteMachine(maq: Machine) {
    setSubmitting(true);
    try {
      await deleteMachineFs(user, maq);
      setDeletingMachine(null);
      notify('ok', `${maq.codigo} removido da frota ativa.`);
    } catch (err) {
      handleActionError(err, 'Erro ao remover equipamento.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReleaseFromWorkshop(maq: Machine) {
    setSubmitting(true);
    try {
      await releaseMachineFromWorkshopFs(user, maq);
      notify('ok', `${maq.codigo} liberado da oficina e disponível no pátio.`);
    } catch (err) {
      handleActionError(err, 'Erro ao liberar equipamento da oficina.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownloadBadgePng() {
    if (!badgeModal) return;
    setDownloadingBadgePng(true);
    try {
      await downloadBadgePng(badgeModal, state.companyBranding);
      notify(
        'ok',
        badgeModal.isTag
          ? 'Adesivo PNG da tag (QR Code + Logo) baixado — pronto para enviar à gráfica.'
          : 'Imagem PNG do crachá baixada — pronta para enviar no WhatsApp.',
      );
    } catch (err) {
      notify(
        'err',
        err instanceof Error ? err.message : 'Erro ao gerar imagem PNG.',
      );
    } finally {
      setDownloadingBadgePng(false);
    }
  }

  async function handleCreatePart(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const nfFinal = partForm.nf.trim() || nextNfNumber(state.parts);
      const createdPart = await createPartReleaseFs(user, state.parts, {
        nf: nfFinal,
        tipoMaterial: partForm.tipoMaterial,
        responsavelRetirada: partForm.responsavelRetirada,
        documentoResponsavel: partForm.documentoResponsavel,
        destino: partForm.destino,
        observacao: partForm.observacao,
        itens: partItems,
      });
      setPartForm({
        nf: '',
        tipoMaterial: 'Peças e Acessórios',
        responsavelRetirada: '',
        documentoResponsavel: '',
        destino: '',
        observacao: '',
      });
      setPartItems([{ categoria: 'Peça', codigo: '', descricao: '', quantidade: '1 un' }]);
      setNfModalPart(createdPart);
      notify(
        'ok',
        `NF ${createdPart.nf} gerada para impressão e enviada digitalmente à portaria.`
      );
    } catch (err) {
      handleActionError(err, 'Erro ao emitir NF de liberação.');
    } finally {
      setSubmitting(false);
    }
  }

  function openEditPart(part: PartRelease) {
    setEditPartForm({
      nf: part.nf,
      tipoMaterial: part.tipoMaterial || 'Peças e Acessórios',
      responsavelRetirada: part.responsavelRetirada || '',
      documentoResponsavel: part.documentoResponsavel || '',
      destino: part.destino,
      observacao: part.observacao || '',
    });
    setEditPartItems(
      part.itens && part.itens.length > 0
        ? part.itens.map((i) => ({ ...i, codigo: i.codigo || '' }))
        : [
            {
              categoria: part.tipoMaterial || 'Peça / Acessório',
              codigo: '',
              descricao: part.descricao,
              quantidade: part.quantidade,
            },
          ]
    );
    setEditingPart(part);
  }

  async function handleUpdatePart(e: FormEvent) {
    e.preventDefault();
    if (!editingPart) return;
    setSubmitting(true);
    try {
      await updatePartReleaseFs(user, editingPart, {
        nf: editPartForm.nf,
        tipoMaterial: editPartForm.tipoMaterial,
        responsavelRetirada: editPartForm.responsavelRetirada,
        documentoResponsavel: editPartForm.documentoResponsavel,
        destino: editPartForm.destino,
        observacao: editPartForm.observacao,
        itens: editPartItems,
      });
      const nfLabel = editPartForm.nf.trim().toUpperCase() || editingPart.nf;
      setEditingPart(null);
      notify('ok', `NF ${nfLabel} atualizada com sucesso.`);
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar guia de peças.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeletePart(part: PartRelease) {
    setSubmitting(true);
    try {
      await deletePartReleaseFs(user, part);
      setDeletingPart(null);
      notify('ok', `Guia ${part.nf} excluída.`);
    } catch (err) {
      handleActionError(err, 'Erro ao excluir guia de peças.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateVisitor(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createVisitorFs(user, state.visitors, visForm);
      setVisForm({
        nome: '',
        documento: '',
        empresa: '',
        motivo: '',
        responsavel: '',
        placa: '',
        dataPrevista: 'Hoje',
      });
      notify('ok', 'Terceiro pré-cadastrado e liberado para entrada na portaria.');
    } catch (err) {
      handleActionError(err, 'Erro ao pré-cadastrar terceiro.');
    } finally {
      setSubmitting(false);
    }
  }

  function openEditVisitor(visitor: Visitor) {
    setEditVisForm({
      nome: visitor.nome,
      documento: visitor.documento,
      empresa: visitor.empresa,
      motivo: visitor.motivo,
      responsavel: visitor.responsavel,
      placa: visitor.placa || '',
      dataPrevista: visitor.dataPrevista || 'Hoje',
    });
    setEditingVisitor(visitor);
  }

  async function handleUpdateVisitor(e: FormEvent) {
    e.preventDefault();
    if (!editingVisitor) return;
    setSubmitting(true);
    try {
      await updateVisitorFs(user, editingVisitor, editVisForm);
      const visName = editVisForm.nome.trim() || editingVisitor.nome;
      setEditingVisitor(null);
      notify('ok', `Cadastro de ${visName} atualizado com sucesso.`);
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar cadastro do terceiro.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteVisitor(visitor: Visitor) {
    setSubmitting(true);
    try {
      await deleteVisitorFs(user, visitor);
      setDeletingVisitor(null);
      notify('ok', `Cadastro de ${visitor.nome} excluído.`);
    } catch (err) {
      handleActionError(err, 'Erro ao excluir terceiro.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateOperatorOrInvite(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (opAuthMethod === 'credentials') {
        await createOperatorWithCredentialsFs(user, state.operators, opForm);
        setOpForm({ nome: '', email: '', cpf: '', senha: '', role: 'porteiro' });
        notify(
          'ok',
          'Operador cadastrado com sucesso! Já pode entrar no Modo Guarita com CPF/E-mail e senha.'
        );
      } else {
        await createOperatorInviteFs(user, state.invites, opForm);
        setOpForm({ nome: '', email: '', cpf: '', senha: '', role: 'porteiro' });
        notify('ok', 'E-mail Google autorizado! O operador já pode entrar no sistema.');
      }
    } catch (err) {
      handleActionError(err, 'Erro ao cadastrar operador.');
    } finally {
      setSubmitting(false);
    }
  }

  function openEditInvite(invite: OperatorInvite) {
    setEditInvForm({
      nome: invite.nome,
      cpf: invite.cpf || '',
      role: invite.role,
    });
    setEditingInvite(invite);
  }

  async function handleUpdateInvite(e: FormEvent) {
    e.preventDefault();
    if (!editingInvite) return;
    setSubmitting(true);
    try {
      await updateOperatorInviteFs(user, state.invites, editingInvite, editInvForm);
      setEditingInvite(null);
      notify('ok', 'Autorização Google atualizada com sucesso.');
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar autorização Google.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteInvite(invite: OperatorInvite) {
    setSubmitting(true);
    try {
      await deleteOperatorInviteFs(user, invite);
      setDeletingInvite(null);
      notify('ok', `Convite de ${invite.email} removido.`);
    } catch (err) {
      handleActionError(err, 'Erro ao remover convite.');
    } finally {
      setSubmitting(false);
    }
  }

  function openEditOperator(op: OperatorRecord) {
    setEditOpForm({
      nome: op.nome,
      cpf: op.cpf || '',
      role: op.role,
    });
    setEditingOperator(op);
  }

  async function handleUpdateOperator(e: FormEvent) {
    e.preventDefault();
    if (!editingOperator) return;
    setSubmitting(true);
    try {
      await updateOperatorFs(user, state.operators, editingOperator, editOpForm);
      const updatedName = editOpForm.nome.trim() || editingOperator.nome;
      setEditingOperator(null);
      notify('ok', `Operador ${updatedName} atualizado com sucesso.`);
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar operador.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteOperator(op: OperatorRecord) {
    setSubmitting(true);
    try {
      await deleteOperatorFs(user, op, state.activeGuard);
      setDeletingOperator(null);
      notify('ok', `Operador ${op.nome} excluído do sistema.`);
    } catch (err) {
      handleActionError(err, 'Erro ao excluir operador.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleOperator(op: OperatorRecord) {
    setSubmitting(true);
    try {
      await toggleOperatorActiveFs(user, op, state.activeGuard);
      notify('ok', 'Status do operador atualizado.');
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar operador.');
    } finally {
      setSubmitting(false);
    }
  }

  function openVisitorPass(v: Visitor) {
    setBadgeModal({
      title: v.nome,
      subtitle: `${v.empresa} · Passe de Terceiro`,
      code: v.qrCode,
      details: [
        `Documento: ${v.documento}`,
        `Responsável interno: ${v.responsavel}`,
        v.placa ? `Placa: ${v.placa}` : 'Sem veículo informado',
      ],
    });
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof Activity }> = [
    { id: 'monitor', label: 'Monitoramento ao Vivo', icon: Activity },
    { id: 'funcionarios', label: 'Funcionários & QR Code', icon: IdCard },
    { id: 'maquinas', label: 'Frota & Patrimônio', icon: Truck },
    { id: 'pecas', label: 'Liberação de Peças / NF', icon: Wrench },
    { id: 'visitantes', label: 'Pré-Cadastro Terceiros', icon: UserPlus },
    { id: 'operadores', label: 'Logins (Porteiros/RH)', icon: KeyRound },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones with full-width fleet banner */}
      <header className="no-print sticky top-0 z-30 overflow-hidden bg-slate-900 text-white border-b border-slate-800">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[url('/assets/aistudio/M_quinas_Pesadas_em_A__o_6aa7f52d.png')] bg-repeat-x bg-bottom bg-[length:auto_118%] opacity-55 pointer-events-none select-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-slate-900/85 via-slate-900/55 to-slate-900/85 pointer-events-none"
        />
        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg bg-slate-900/70 backdrop-blur-[2px]">
            <Shield className="w-5 h-5 text-blue-400 shrink-0" />
            <span className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap drop-shadow-sm">
              Portaria
            </span>
          </div>

          <div className="hidden md:flex items-center gap-4 text-sm text-slate-100 truncate px-3 py-1 rounded-lg bg-slate-900/70 backdrop-blur-[2px] drop-shadow-sm">
            <span className="truncate font-medium">RH & Administração · {user.nome}</span>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-2 bg-slate-900/85 hover:bg-slate-800 text-white text-xs font-medium rounded-lg border border-slate-600/80 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer backdrop-blur-[2px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <div className="no-print flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
        {/* Desktop Sidebar Navigation */}
        <aside className="lg:w-64 shrink-0">
          <nav
            aria-label="Seções administrativas"
            className="bg-white border border-slate-200 rounded-xl p-2 flex lg:flex-col gap-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left ${
                    isActive
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Guardhouse Live Status Box */}
          <div className="mt-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <UserCheck className="w-4 h-4 text-slate-400 shrink-0" />
              <span>Status da guarita</span>
            </div>
            {state.activeGuard ? (
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {state.activeGuard.nome}
                </p>
                <p className="text-xs text-emerald-700 mt-0.5 tabular-nums">
                  Em turno ativo desde {formatTime(state.activeGuard.turnoInicio)}
                </p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-medium text-slate-700">
                  Guarita sem turno ativo
                </p>
                <p className="text-xs text-amber-700 mt-0.5">
                  Nenhum porteiro conectado no momento
                </p>
              </div>
            )}
            <p className="text-xs text-slate-400 pt-2 border-t border-slate-100 tabular-nums">
              Atualizado às {formatTime(state.serverTime)}
            </p>
            <div className="pt-1">
              <PWAInstallButton variant="subtle" />
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 space-y-6">
          {feedback && (
            <div
              role="status"
              className={`px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-3 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* 4-column KPI Strip */}
          <section aria-label="Indicadores operacionais" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Funcionários no pátio</span>
                <Users className="w-4 h-4 text-blue-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {stats.funcDentro}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                De {stats.funcTotal} colaboradores cadastrados
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Frota e máquinas em obra</span>
                <Truck className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {stats.maqFora}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {stats.maqPatio} equipamentos disponíveis no pátio
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Terceiros no pátio</span>
                <HardHat className="w-4 h-4 text-slate-700" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {stats.visDentro}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {stats.visAguardando} aguardando liberação de entrada
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Peças e cargas liberadas</span>
                <PackageCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {stats.pecasLiberadas}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {stats.pecasPendentes} aguardando conferência na guarita
              </p>
            </div>
          </section>

          {/* TAB 1: MONITORAMENTO AO VIVO */}
          {activeTab === 'monitor' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Monitoramento ao vivo e trilha de auditoria
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Registros imutáveis gravados automaticamente por cada operação da guarita e do RH
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
                  {!state.seeded && state.employees.length === 0 && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSeedDemoData}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Database className="w-4 h-4" />
                      <span>Carregar Dados Iniciais de Demonstração</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={exportLogsCsv}
                    className="px-3.5 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Exportar CSV</span>
                  </button>
                </div>
              </div>

              <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row gap-3 justify-between items-stretch lg:items-center bg-slate-50/70">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
                  {(
                    [
                      ['todos', 'Todos'],
                      ['funcionario', 'Funcionários'],
                      ['frota', 'Frota'],
                      ['peca', 'Peças / NF'],
                      ['terceiro', 'Terceiros'],
                      ['guarita', 'Guarita'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLogCategory(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        logCategory === key
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full lg:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Buscar por nome, placa, NF..."
                    className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                      <th className="py-2.5 px-4 whitespace-nowrap">Data / Hora</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Categoria</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Evento e Alvo</th>
                      <th className="py-2.5 px-4">Detalhes</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Operador</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 px-4 text-center text-slate-500">
                          Nenhum registro encontrado para os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {formatDateTime(log.timestamp)}
                          </td>
                          <td className="py-2.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                            {CATEGORY_LABELS[log.categoria]}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{log.acao}</div>
                            <div className="text-xs text-slate-500">{log.alvo}</div>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 max-w-md">
                            {log.detalhes}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                            <span>{log.operadorNome}</span>
                            <span className="text-slate-400 mx-1">·</span>
                            <span className="text-slate-500">
                              {log.operadorRole === 'admin' ? 'RH/Admin' : 'Porteiro'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 2: FUNCIONÁRIOS & QR CODE */}
          {activeTab === 'funcionarios' && (
            <div className="space-y-6">
              {/* Identidade Visual do Crachá (Empresa Cliente) */}
              <section className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {state.companyBranding.logoBase64 ? (
                    <img
                      src={state.companyBranding.logoBase64}
                      alt="Logo Empresa"
                      className="h-12 w-auto max-w-[140px] object-contain border border-slate-200 rounded-lg p-1 bg-slate-50 shrink-0"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
                      <Building2 className="w-5 h-5" />
                    </div>
                  )}
                  <div>
                    <h4 className="font-bold text-sm text-slate-800">
                      Identidade Visual do Crachá (Empresa Cliente)
                    </h4>
                    <p className="text-xs text-slate-500">
                      Suba a logo da empresa que aparecerá no crachá virtual dos colaboradores.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                  <input
                    type="text"
                    placeholder="Nome da Empresa"
                    value={companyNome}
                    onChange={(e) => {
                      setCompanyNome(e.target.value);
                      setCompanyNomeDirty(true);
                    }}
                    className="flex-1 min-w-[180px] sm:w-52 px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSaveCompanyName()}
                    className="px-3 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    Salvar Nome
                  </button>
                  <label className="cursor-pointer bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3 py-2 rounded-lg whitespace-nowrap">
                    Escolher Logo
                    <input
                      type="file"
                      accept="image/*"
                      disabled={submitting}
                      onChange={(e) => void handleLogoFileChange(e)}
                      className="hidden"
                    />
                  </label>
                  {state.companyBranding.logoBase64 && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleRemoveCompanyLogo()}
                      title="Remover logo"
                      className="p-2 border border-slate-200 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-5">
                <h2 className="text-base font-semibold text-slate-900 mb-1">
                  Cadastrar funcionário e gerar crachá QR Code
                </h2>
                <p className="text-xs text-slate-500 mb-4">
                  O código QR exclusivo permite registro rápido na guarita. Para cargos de Vigia/Porteiro ou Administração, a opção de cadastrar E-mail e Senha de acesso aparece ao selecionar o cargo.
                </p>

                <form onSubmit={handleCreateEmployee} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Nome completo"
                    value={empForm.nome}
                    onChange={(e) => setEmpForm({ ...empForm, nome: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    required
                    maxLength={11}
                    inputMode="numeric"
                    placeholder="CPF (11 números)"
                    value={empForm.cpf}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, cpf: e.target.value.replace(/\D/g, '').slice(0, 11) })
                    }
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    placeholder="Matrícula (opcional)"
                    value={empForm.matricula}
                    onChange={(e) => setEmpForm({ ...empForm, matricula: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="space-y-2">
                    <select
                      required={!customCargoMode}
                      value={customCargoMode ? '__OUTRO__' : empForm.cargo}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__OUTRO__') {
                          setCustomCargoMode(true);
                          setEmpForm({ ...empForm, cargo: '' });
                        } else {
                          setCustomCargoMode(false);
                          const matchedGroup = Object.entries(LISTA_PROFISSOES).find(([, items]) =>
                            items.includes(val)
                          )?.[0];
                          const isPrevGroup = Object.keys(LISTA_PROFISSOES).includes(empForm.setor);
                          setEmpForm({
                            ...empForm,
                            cargo: val,
                            setor:
                              !empForm.setor || isPrevGroup
                                ? matchedGroup || empForm.setor
                                : empForm.setor,
                          });
                          const inferredRole = getSystemRoleForCargo(val);
                          if (inferredRole) {
                            setEmpAccessForm((prev) => ({ ...prev, role: inferredRole }));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">
                        Selecione a Profissão / Cargo...
                      </option>
                      {Object.entries(LISTA_PROFISSOES).map(([grupo, profissoes]) => (
                        <optgroup key={grupo} label={grupo}>
                          {profissoes.map((prof) => (
                            <option key={prof} value={prof}>
                              {prof}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      <option value="__OUTRO__">Outro cargo (digitar manualmente)</option>
                    </select>
                    {customCargoMode && (
                      <input
                        type="text"
                        required
                        placeholder="Digite o cargo / função"
                        value={empForm.cargo}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEmpForm({ ...empForm, cargo: val });
                          const inferredRole = getSystemRoleForCargo(val);
                          if (inferredRole) {
                            setEmpAccessForm((prev) => ({ ...prev, role: inferredRole }));
                          }
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    )}
                  </div>
                  <input
                    type="tel"
                    maxLength={20}
                    placeholder="WhatsApp (DDD + Número, opcional)"
                    value={empForm.telefone}
                    onChange={(e) => setEmpForm({ ...empForm, telefone: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Setor / Obra"
                    value={empForm.setor}
                    onChange={(e) => setEmpForm({ ...empForm, setor: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    placeholder="Turno"
                    value={empForm.turno}
                    onChange={(e) => setEmpForm({ ...empForm, turno: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="w-12 h-16 rounded-lg bg-white border border-slate-300 overflow-hidden flex items-center justify-center shrink-0">
                        {empForm.foto3x4 ? (
                          <img
                            src={empForm.foto3x4}
                            alt="Prévia 3x4"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400">3x4</span>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-800">
                          {empForm.foto3x4 ? 'Foto 3x4 pronta para o crachá ✓' : 'Foto 3x4 do Colaborador'}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPhotoCameraTarget('create')}
                            className="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 shrink-0" />
                            <span>Tirar Foto 3x4</span>
                          </button>
                          <label className="cursor-pointer bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
                            <Smartphone className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span>Câmera Celular</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={(e) => void handleEmpPhotoChange(e)}
                              className="hidden"
                            />
                          </label>
                          <label className="cursor-pointer bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
                            <ImagePlus className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            <span>Galeria</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => void handleEmpPhotoChange(e)}
                              className="hidden"
                            />
                          </label>
                          {empForm.foto3x4 && (
                            <button
                              type="button"
                              onClick={() => setEmpForm({ ...empForm, foto3x4: '' })}
                              title="Remover foto 3x4"
                              className="px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 border border-red-200 bg-white rounded-lg cursor-pointer"
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="ml-auto px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Cadastrar</span>
                    </button>
                  </div>

                  {getSystemRoleForCargo(empForm.cargo) !== null && (
                    <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={empAccessForm.enabled}
                            onChange={(e) =>
                              setEmpAccessForm({ ...empAccessForm, enabled: e.target.checked })
                            }
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
                            <KeyRound className="w-4 h-4 text-blue-600" />
                            <span>Cadastrar acesso ao sistema (E-mail / CPF + Senha)</span>
                          </span>
                        </label>
                        <span className="text-xs text-blue-800 font-medium">
                          Exclusivo para Vigia/Porteiro e Pessoal Administrativo
                        </span>
                      </div>

                      {empAccessForm.enabled && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <select
                            value={empAccessForm.role}
                            onChange={(e) =>
                              setEmpAccessForm({
                                ...empAccessForm,
                                role: e.target.value === 'admin' ? 'admin' : 'porteiro',
                              })
                            }
                            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            <option value="porteiro">Modo Guarita (Porteiro / Vigia)</option>
                            <option value="admin">RH / Administração (Painel Admin)</option>
                          </select>
                          <input
                            type="text"
                            inputMode="email"
                            placeholder="E-mail (opcional — deixe em branco para usar só o CPF)"
                            value={empAccessForm.email}
                            onChange={(e) =>
                              setEmpAccessForm({ ...empAccessForm, email: e.target.value })
                            }
                            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                          <input
                            type="password"
                            required
                            minLength={6}
                            placeholder="Senha de acesso (mín. 6 caracteres)"
                            value={empAccessForm.senha}
                            onChange={(e) =>
                              setEmpAccessForm({ ...empAccessForm, senha: e.target.value })
                            }
                            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Quadro de colaboradores ({filteredEmployees.length})
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      placeholder="Filtrar colaborador ou código..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-2.5 px-4">Código QR</th>
                        <th className="py-2.5 px-4">Colaborador</th>
                        <th className="py-2.5 px-4">Cargo / Setor</th>
                        <th className="py-2.5 px-4">Situação atual</th>
                        <th className="py-2.5 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredEmployees.map((emp) => {
                        const matchedOp = state.operators.find(
                          (op) => op.cpf && op.cpf === emp.cpf
                        );
                        return (
                        <tr key={emp.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-800 whitespace-nowrap">
                            {emp.qrCode}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-3">
                              {emp.foto3x4 ? (
                                <img
                                  src={emp.foto3x4}
                                  alt={emp.nome}
                                  className="w-12 h-16 object-cover rounded-lg border border-slate-300 shadow-sm shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-16 bg-slate-100 border border-slate-200 rounded-lg flex items-center justify-center text-slate-400 text-[10px] font-semibold shrink-0">
                                  3x4
                                </div>
                              )}
                              <div>
                                <div className="font-medium text-slate-900">{emp.nome}</div>
                                <div className="text-xs text-slate-500 font-mono tabular-nums">
                                  CPF {formatCpf(emp.cpf)} · {emp.matricula}
                                </div>
                                {emp.telefone && (
                                  <div className="text-xs text-slate-500">
                                    WhatsApp: {emp.telefone}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{emp.cargo}</span>
                              {matchedOp && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                                    matchedOp.role === 'admin'
                                      ? 'bg-slate-200 text-slate-800'
                                      : 'bg-blue-100 text-blue-800'
                                  }`}
                                >
                                  {matchedOp.role === 'admin' ? 'Acesso RH' : 'Acesso Guarita'}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-400">
                              {emp.setor} · {emp.turno}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-xs">
                            <span
                              className={
                                emp.status === 'dentro'
                                  ? 'font-semibold text-emerald-700'
                                  : 'font-medium text-slate-500'
                              }
                            >
                              {emp.status === 'dentro' ? 'No pátio' : 'Fora da unidade'}
                            </span>
                            {emp.ultimoRegistroEm && (
                              <span className="text-slate-400 ml-1.5 tabular-nums">
                                · {formatTime(emp.ultimoRegistroEm)}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const details = [
                                    `Matrícula: ${emp.matricula}`,
                                    `CPF: ${formatCpf(emp.cpf)}`,
                                    `Turno: ${emp.turno}`,
                                  ];
                                  if (emp.telefone) {
                                    details.push(`WhatsApp: ${emp.telefone}`);
                                  }
                                  setBadgeModal({
                                    title: emp.nome,
                                    subtitle: `${emp.cargo} · ${emp.setor}`,
                                    code: emp.qrCode,
                                    details,
                                    isEmployee: true,
                                    photoBase64: emp.foto3x4 || '',
                                  });
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>Crachá QR</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditEmployee(emp)}
                                title="Editar funcionário"
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingEmployee(emp)}
                                title="Excluir funcionário"
                                className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: FROTA & PATRIMÔNIO */}
          {activeTab === 'maquinas' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Cadastrar veículo ou máquina patrimonial
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {maqForm.tipo === 'maquina'
                        ? 'Modo Máquina: exibe apenas Horímetro (sem placa e sem KM)'
                        : 'Modo Frota: exibe Placa e Quilometragem em KM (sem horímetro)'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-start">
                    <div
                      role="group"
                      aria-label="Modo de preenchimento"
                      className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setMaqForm((prev) => ({
                            ...prev,
                            modoManual: false,
                            tipoEquipamento:
                              prev.tipoEquipamento === '__manual__' ? '' : prev.tipoEquipamento,
                            marca: prev.marca === '__manual__' ? '' : prev.marca,
                          }))
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          !maqForm.modoManual
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Lista Padrão
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMaqForm((prev) => ({
                            ...prev,
                            modoManual: true,
                          }))
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          maqForm.modoManual
                            ? 'bg-amber-600 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Cadastro Manual
                      </button>
                    </div>

                    <div
                      role="group"
                      aria-label="Tipo de patrimônio"
                      className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setMaqForm((prev) => ({
                            ...prev,
                            tipo: 'maquina',
                            placa: '',
                          }))
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          maqForm.tipo === 'maquina'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Máquina (Horímetro)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMaqForm((prev) => ({
                            ...prev,
                            tipo: 'frota',
                          }))
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          maqForm.tipo === 'frota'
                            ? 'bg-slate-900 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Frota (KM + Placa)
                      </button>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleCreateMachine} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={30}
                    placeholder="Nº Patrimônio (Ex: PAT-009)"
                    value={maqForm.codigo}
                    onChange={(e) => setMaqForm({ ...maqForm, codigo: e.target.value.toUpperCase() })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {maqForm.modoManual || maqForm.tipoEquipamento === '__manual__' ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        placeholder="Tipo manual (Ex: Perfuratriz, Quadriciclo...)"
                        value={maqForm.tipoEquipamentoManual}
                        onChange={(e) =>
                          setMaqForm({ ...maqForm, tipoEquipamentoManual: e.target.value })
                        }
                        className="flex-1 min-w-0 px-3 py-2 text-sm border border-amber-300 bg-amber-50/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      {!maqForm.modoManual && (
                        <button
                          type="button"
                          onClick={() =>
                            setMaqForm({
                              ...maqForm,
                              tipoEquipamento: '',
                              tipoEquipamentoManual: '',
                            })
                          }
                          title="Voltar para a lista padrão"
                          className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg bg-white shrink-0 cursor-pointer"
                        >
                          Lista
                        </button>
                      )}
                    </div>
                  ) : (
                    <select
                      required
                      value={maqForm.tipoEquipamento}
                      onChange={(e) => {
                        const nextEquip = e.target.value;
                        if (nextEquip === '__manual__') {
                          setMaqForm({
                            ...maqForm,
                            tipoEquipamento: '__manual__',
                          });
                          return;
                        }
                        const nextTipo = nextEquip
                          ? getTipoPatrimonioByCategoria(nextEquip)
                          : maqForm.tipo;
                        setMaqForm({
                          ...maqForm,
                          tipoEquipamento: nextEquip,
                          tipo: nextTipo,
                          placa: nextTipo === 'maquina' ? '' : maqForm.placa,
                        });
                      }}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">Selecione o Tipo de Máquina / Veículo...</option>
                      {Object.entries(TIPOS_FROTA).map(([grupo, itens]) => (
                        <optgroup key={grupo} label={grupo}>
                          {itens.map((item) => (
                            <option key={`${grupo}-${item}`} value={item}>
                              {item}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      <option value="__manual__">+ Outro (Digitar manualmente...)</option>
                    </select>
                  )}

                  {maqForm.modoManual || maqForm.marca === '__manual__' ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        required={!maqForm.modoManual}
                        maxLength={60}
                        placeholder={
                          maqForm.modoManual
                            ? 'Marca / Fabricante (Opcional)'
                            : 'Digite a marca manualmente...'
                        }
                        value={maqForm.marcaManual}
                        onChange={(e) => setMaqForm({ ...maqForm, marcaManual: e.target.value })}
                        className="flex-1 min-w-0 px-3 py-2 text-sm border border-amber-300 bg-amber-50/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      {!maqForm.modoManual && (
                        <button
                          type="button"
                          onClick={() =>
                            setMaqForm({
                              ...maqForm,
                              marca: '',
                              marcaManual: '',
                            })
                          }
                          title="Voltar para a lista de marcas"
                          className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg bg-white shrink-0 cursor-pointer"
                        >
                          Lista
                        </button>
                      )}
                    </div>
                  ) : (
                    <select
                      required
                      value={maqForm.marca}
                      onChange={(e) => {
                        const nextMarca = e.target.value;
                        if (nextMarca === '__manual__') {
                          setMaqForm({
                            ...maqForm,
                            marca: '__manual__',
                          });
                          return;
                        }
                        const brandGroup = Object.entries(MARCAS_FROTA).find(([, brands]) =>
                          brands.includes(nextMarca)
                        )?.[0];
                        const nextTipo =
                          !maqForm.tipoEquipamento && brandGroup
                            ? getTipoPatrimonioByCategoria(brandGroup)
                            : maqForm.tipo;
                        setMaqForm({
                          ...maqForm,
                          marca: nextMarca,
                          tipo: nextTipo,
                          placa: nextTipo === 'maquina' ? '' : maqForm.placa,
                        });
                      }}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">Selecione a Marca...</option>
                      {Object.entries(MARCAS_FROTA).map(([grupo, itens]) => (
                        <optgroup key={grupo} label={grupo}>
                          {itens.map((marca) => (
                            <option key={`${grupo}-${marca}`} value={marca}>
                              {marca}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      <option value="__manual__">+ Outra marca (Digitar manualmente...)</option>
                    </select>
                  )}
                  <input
                    type="text"
                    required
                    placeholder={
                      maqForm.tipo === 'maquina'
                        ? 'Modelo da máquina (Ex: Escavadeira 320D)'
                        : 'Modelo do veículo (Ex: FH 540 / Hilux)'
                    }
                    value={maqForm.modelo}
                    onChange={(e) => setMaqForm({ ...maqForm, modelo: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />

                  {maqForm.tipo === 'frota' && (
                    <input
                      type="text"
                      placeholder="Placa do veículo (Ex: ABC-1D23)"
                      value={maqForm.placa}
                      onChange={(e) => setMaqForm({ ...maqForm, placa: e.target.value.toUpperCase() })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  )}

                  <input
                    type="text"
                    required
                    placeholder={
                      maqForm.tipo === 'maquina'
                        ? 'Horímetro atual (Ex: 4.820 h)'
                        : 'Quilometragem / KM (Ex: 142.310 km)'
                    }
                    value={maqForm.horimetro}
                    onChange={(e) => setMaqForm({ ...maqForm, horimetro: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />

                  <select
                    value={maqForm.responsavel}
                    onChange={(e) => setMaqForm({ ...maqForm, responsavel: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Responsável pela máquina (Opcional)</option>
                    {sortedEmployees.map((emp) => (
                      <option key={emp.id} value={emp.nome}>
                        {emp.nome} · {emp.cargo}
                      </option>
                    ))}
                  </select>

                  <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
                    <input
                      type="text"
                      placeholder="Obra / Destino padrão"
                      value={maqForm.obraPadrao}
                      onChange={(e) => setMaqForm({ ...maqForm, obraPadrao: e.target.value })}
                      className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Cadastrar</span>
                    </button>
                  </div>
                </form>
              </section>

              {state.machines.some((m) => m.emManutencao) && (
                <section className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-amber-900">
                    <Wrench className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-xs sm:text-sm">
                      <strong className="font-bold">
                        {state.machines.filter((m) => m.emManutencao).length}{' '}
                        {state.machines.filter((m) => m.emManutencao).length === 1
                          ? 'equipamento bloqueado para Oficina / Manutenção'
                          : 'equipamentos bloqueados para Oficina / Manutenção'}
                      </strong>
                      <p className="text-xs text-amber-800 mt-0.5">
                        A saída pela portaria permanece bloqueada até você clicar em &ldquo;Liberar Oficina&rdquo; na tabela abaixo.
                      </p>
                    </div>
                  </div>
                </section>
              )}

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Frota cadastrada ({filteredMachines.length})
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={maqSearch}
                      onChange={(e) => setMaqSearch(e.target.value)}
                      placeholder="Filtrar patrimônio, placa..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-2.5 px-4">Patrimônio / QR</th>
                        <th className="py-2.5 px-4">Equipamento</th>
                        <th className="py-2.5 px-4">Localização / Obra</th>
                        <th className="py-2.5 px-4">Leitura</th>
                        <th className="py-2.5 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredMachines.map((maq) => (
                        <tr
                          key={maq.id}
                          className={
                            maq.emManutencao
                              ? 'bg-amber-50/40 hover:bg-amber-50/70'
                              : 'hover:bg-slate-50/80'
                          }
                        >
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {maq.codigo}
                            </div>
                            <div className="font-mono text-xs text-slate-400">{maq.qrCode}</div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-900">{maq.nome}</span>
                              {maq.emManutencao && (
                                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200 text-[10px] font-bold inline-flex items-center gap-1">
                                  <Lock className="w-3 h-3" />
                                  <span>Oficina</span>
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {maq.placa && maq.placa !== 'S/ Placa' && (
                                <>
                                  <span className="font-mono">{maq.placa}</span> ·{' '}
                                </>
                              )}
                              {maq.marca ? `${maq.marca} · ` : ''}
                              {maq.categoria}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs">
                            {maq.emManutencao ? (
                              <div>
                                <div className="font-bold text-red-700">
                                  Bloqueado para Oficina / Manutenção
                                </div>
                                <div className="text-slate-600 mt-0.5">
                                  {maq.manutencaoModalidade || 'Manutenção'}
                                  {maq.manutencaoOrigem ? ` · Origem: ${maq.manutencaoOrigem}` : ''}
                                  {maq.manutencaoTransporte && maq.manutencaoTransporte !== 'N/A'
                                    ? ` · Prancha: ${maq.manutencaoTransporte}`
                                    : ''}
                                </div>
                                {maq.manutencaoDefeito && (
                                  <div className="text-slate-700 mt-0.5">
                                    Defeito: {maq.manutencaoDefeito}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <>
                                <div
                                  className={
                                    maq.status === 'obra'
                                      ? 'font-semibold text-amber-700'
                                      : 'font-semibold text-emerald-700'
                                  }
                                >
                                  {maq.status === 'obra' ? 'Em obra externa' : 'No pátio'}
                                </div>
                                <div className="text-slate-500 mt-0.5">
                                  {maq.status === 'obra'
                                    ? `${maq.destinoAtual || maq.obraPadrao} · Condutor: ${maq.motoristaAtual || maq.responsavel || '—'}`
                                    : `${maq.obraPadrao}${maq.responsavel ? ` · Resp.: ${maq.responsavel}` : ''}`}
                                </div>
                              </>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                            {maq.horimetro}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {maq.emManutencao && (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleReleaseFromWorkshop(maq)}
                                  title="Liberar equipamento da oficina para operação"
                                  className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Liberar Oficina</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const tipoPat = getTipoPatrimonioFromMachine(maq);
                                  const details: string[] = [];
                                  if (tipoPat === 'frota' && maq.placa && maq.placa !== 'S/ Placa') {
                                    details.push(`Placa: ${maq.placa}`);
                                  }
                                  if (maq.responsavel) {
                                    details.push(`Responsável: ${maq.responsavel}`);
                                  }
                                  details.push(`Destino padrão: ${maq.obraPadrao}`);
                                  details.push(
                                    `${tipoPat === 'maquina' ? 'Horímetro' : 'KM'}: ${maq.horimetro}`
                                  );
                                  setBadgeModal({
                                    title: maq.nome,
                                    subtitle: `${maq.codigo}${maq.marca ? ` · ${maq.marca}` : ''} · ${maq.categoria}`,
                                    code: maq.qrCode,
                                    details,
                                    isTag: true,
                                  });
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>Tag QR</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditMachine(maq)}
                                title="Editar equipamento"
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingMachine(maq)}
                                title="Excluir equipamento"
                                className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: GERADOR DE NF / LIBERAÇÃO DE PEÇAS E ACESSÓRIOS */}
          {activeTab === 'pecas' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Gerador de NF para liberação de peças e acessórios
                    </h2>
                    <p className="text-xs text-slate-500">
                      Gera a NF pronta para imprimir ao portador e envia automaticamente em tempo real para conferência da portaria
                    </p>
                  </div>
                </div>

                <form onSubmit={handleCreatePart} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Número da NF / Guia
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          placeholder={`Auto: ${nextNfNumber(state.parts)}`}
                          value={partForm.nf}
                          onChange={(e) => setPartForm({ ...partForm, nf: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPartForm((prev) => ({
                              ...prev,
                              nf: nextNfNumber(state.parts),
                            }))
                          }
                          className="px-2.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Gerar nº
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Natureza / Categoria
                      </label>
                      <select
                        value={partForm.tipoMaterial}
                        onChange={(e) =>
                          setPartForm({ ...partForm, tipoMaterial: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="Peças e Acessórios">Peças e Acessórios</option>
                        <option value="Peças de Reposição">Peças de Reposição</option>
                        <option value="Pneu">Pneu</option>
                        <option value="Acessórios e Ferramentas">Acessórios e Ferramentas</option>
                        <option value="EPIs e Materiais">EPIs e Materiais</option>
                        <option value="Envio para Garantia / Manutenção">
                          Envio para Garantia / Manutenção
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Destino / Obra / Recebedor *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Obra Rodovia Norte km 42"
                        value={partForm.destino}
                        onChange={(e) => setPartForm({ ...partForm, destino: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Responsável pela retirada (Portador)
                      </label>
                      <div className="space-y-1.5">
                        <select
                          value=""
                          onChange={(e) => {
                            const emp = state.employees.find((item) => item.id === e.target.value);
                            if (emp) {
                              setPartForm((prev) => ({
                                ...prev,
                                responsavelRetirada: emp.nome,
                                documentoResponsavel: emp.matricula || emp.cpf,
                              }));
                            }
                          }}
                          className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="">Preencher de funcionário cadastrado (opcional)...</option>
                          {sortedEmployees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.nome} · Mat. {emp.matricula}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="Nome de quem vai apresentar na portaria"
                          value={partForm.responsavelRetirada}
                          onChange={(e) =>
                            setPartForm({ ...partForm, responsavelRetirada: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Documento / Matrícula do portador
                      </label>
                      <input
                        type="text"
                        placeholder="CPF, RG ou Matrícula (opcional)"
                        value={partForm.documentoResponsavel}
                        onChange={(e) =>
                          setPartForm({ ...partForm, documentoResponsavel: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Observações para a guarita
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Conferir lacre e placa do veículo"
                        value={partForm.observacao}
                        onChange={(e) => setPartForm({ ...partForm, observacao: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {/* Multi-item NF builder */}
                  <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                          Itens da NF (Peças, Acessórios e Materiais)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Adicione quantos itens precisar para conferência item a item na portaria
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPartItems((prev) => [
                            ...prev,
                            { categoria: 'Peça', codigo: '', descricao: '', quantidade: '1 un' },
                          ])
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar item</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {partItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-slate-200"
                        >
                          <div className="sm:col-span-2">
                            <select
                              value={item.categoria}
                              onChange={(e) =>
                                setPartItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, categoria: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                            >
                              <option value="Peça">Peça</option>
                              <option value="Pneu">Pneu</option>
                              <option value="Acessório">Acessório</option>
                              <option value="Ferramenta">Ferramenta</option>
                              <option value="EPI">EPI</option>
                              <option value="Material">Material</option>
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <input
                              type="text"
                              placeholder="Cód. / Ref."
                              value={item.codigo || ''}
                              onChange={(e) =>
                                setPartItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, codigo: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <input
                              type="text"
                              required
                              placeholder={`Descrição do item ${idx + 1} *`}
                              value={item.descricao}
                              onChange={(e) =>
                                setPartItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, descricao: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <input
                              type="text"
                              required
                              placeholder="Qtd. (ex: 2 un)"
                              value={item.quantidade}
                              onChange={(e) =>
                                setPartItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, quantidade: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              disabled={partItems.length <= 1}
                              onClick={() =>
                                setPartItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                              }
                              title="Remover item"
                              className="p-2 text-red-600 hover:bg-red-50 disabled:text-slate-300 disabled:hover:bg-transparent rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-4 h-4" />
                      <span>
                        {submitting ? 'Emitindo NF...' : 'Gerar NF, Imprimir e Enviar à Portaria'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    NFs e Guias de liberação ({filteredParts.length})
                  </h3>
                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={partSearch}
                      onChange={(e) => setPartSearch(e.target.value)}
                      placeholder="Buscar NF, peça, portador ou destino..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-2.5 px-4">NF / Código</th>
                        <th className="py-2.5 px-4">Peças / Acessórios</th>
                        <th className="py-2.5 px-4">Portador / Destino</th>
                        <th className="py-2.5 px-4">Conferência na Portaria</th>
                        <th className="py-2.5 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredParts.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {p.nf}
                            </div>
                            <div className="font-mono text-xs text-slate-400">{p.qrCode}</div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{p.descricao}</div>
                            <div className="text-xs text-slate-500">
                              {p.tipoMaterial ? `${p.tipoMaterial} · ` : ''}
                              {p.quantidade}
                              {p.observacao ? ` · ${p.observacao}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            <div className="font-medium text-slate-800">{p.destino}</div>
                            {p.responsavelRetirada ? (
                              <div className="text-slate-600">
                                Portador: {p.responsavelRetirada}
                                {p.documentoResponsavel ? ` (${p.documentoResponsavel})` : ''}
                              </div>
                            ) : null}
                            <div className="text-slate-400">Aut.: {p.autorizadoPor}</div>
                          </td>
                          <td className="py-2.5 px-4 text-xs">
                            {p.status === 'liberado' ? (
                              <div>
                                <span className="font-semibold text-emerald-700">
                                  Liberado na portaria
                                </span>
                                <div className="text-slate-500 tabular-nums mt-0.5">
                                  {formatDateTime(p.liberadoEm)} · Conf.: {p.conferidoPor}
                                  {p.placaTransporte ? ` · Placa ${p.placaTransporte}` : ''}
                                </div>
                              </div>
                            ) : (
                              <span className="font-semibold text-amber-700">
                                Enviada à portaria · Aguardando conferência
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setNfModalPart(p)}
                                title="Visualizar / Imprimir NF para portador"
                                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Imprimir NF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditPart(p)}
                                title="Editar guia de peças"
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPart(p)}
                                title="Excluir guia de peças"
                                className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 5: PRÉ-CADASTRO TERCEIROS */}
          {activeTab === 'visitantes' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-5">
                <h2 className="text-base font-semibold text-slate-900 mb-1">
                  Pré-cadastrar visitante ou prestador de serviço
                </h2>
                <p className="text-xs text-slate-500 mb-4">
                  Gera passe QR imediato e disponibiliza a autorização diretamente na tela do porteiro
                </p>

                <form onSubmit={handleCreateVisitor} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Nome completo do terceiro"
                    value={visForm.nome}
                    onChange={(e) => setVisForm({ ...visForm, nome: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    required
                    placeholder="CPF ou RG"
                    value={visForm.documento}
                    onChange={(e) => setVisForm({ ...visForm, documento: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Empresa terceirizada"
                    value={visForm.empresa}
                    onChange={(e) => setVisForm({ ...visForm, empresa: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Motivo / Setor a visitar"
                    value={visForm.motivo}
                    onChange={(e) => setVisForm({ ...visForm, motivo: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    placeholder="Responsável interno"
                    value={visForm.responsavel}
                    onChange={(e) => setVisForm({ ...visForm, responsavel: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Placa (opcional)"
                      value={visForm.placa}
                      onChange={(e) => setVisForm({ ...visForm, placa: e.target.value })}
                      className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Agendar</span>
                    </button>
                  </div>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Visitantes e terceiros ({filteredVisitors.length})
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={visSearch}
                      onChange={(e) => setVisSearch(e.target.value)}
                      placeholder="Filtrar nome, empresa ou passe..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-2.5 px-4">Passe QR</th>
                        <th className="py-2.5 px-4">Terceiro / Empresa</th>
                        <th className="py-2.5 px-4">Serviço / Responsável</th>
                        <th className="py-2.5 px-4">Situação</th>
                        <th className="py-2.5 px-4 text-right">Passe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredVisitors.map((v) => (
                        <tr key={v.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-800 whitespace-nowrap">
                            {v.qrCode}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{v.nome}</div>
                            <div className="text-xs text-slate-500">
                              {v.empresa} · Doc. <span className="font-mono">{v.documento}</span>
                              {v.placa ? ` · Veículo ${v.placa}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            <div>{v.motivo}</div>
                            <div className="text-slate-400">
                              Resp.: {v.responsavel} · {v.dataPrevista}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                            {v.status === 'aguardando' && (
                              <span className="font-semibold text-amber-700">Aguardando entrada</span>
                            )}
                            {v.status === 'dentro' && (
                              <span className="font-semibold text-emerald-700 tabular-nums">
                                No pátio (desde {formatTime(v.entradaEm)})
                              </span>
                            )}
                            {v.status === 'saiu' && (
                              <span className="text-slate-500 tabular-nums">
                                Saída às {formatTime(v.saidaEm)}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openVisitorPass(v)}
                                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>Ver QR</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditVisitor(v)}
                                title="Editar terceiro"
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingVisitor(v)}
                                title="Excluir terceiro"
                                className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 6: LOGINS (PORTEIROS / RH) */}
          {activeTab === 'operadores' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 mb-1">
                      Cadastrar operador do sistema (Porteiro ou RH)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Cadastre porteiros e vigias com CPF, e-mail e senha para acesso exclusivo ao Modo Guarita, ou autorize uma Conta Google.
                    </p>
                  </div>

                  <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg shrink-0 self-start">
                    <button
                      type="button"
                      onClick={() => setOpAuthMethod('credentials')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        opAuthMethod === 'credentials'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      E-mail / CPF + Senha
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpAuthMethod('google')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        opAuthMethod === 'google'
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Conta Google
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleCreateOperatorOrInvite}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                >
                  <input
                    type="text"
                    required
                    placeholder="Nome completo do operador"
                    value={opForm.nome}
                    onChange={(e) => setOpForm({ ...opForm, nome: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    maxLength={11}
                    inputMode="numeric"
                    placeholder={
                      opAuthMethod === 'credentials'
                        ? 'CPF (11 números — opcional se informar e-mail)'
                        : 'CPF (opcional, 11 números)'
                    }
                    value={opForm.cpf}
                    onChange={(e) =>
                      setOpForm({ ...opForm, cpf: e.target.value.replace(/\D/g, '').slice(0, 11) })
                    }
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type={opAuthMethod === 'google' ? 'email' : 'text'}
                    inputMode="email"
                    required={opAuthMethod === 'google'}
                    placeholder={
                      opAuthMethod === 'credentials'
                        ? 'E-mail (opcional — deixe vazio se usar CPF)'
                        : 'E-mail Google (obrigatório)'
                    }
                    value={opForm.email}
                    onChange={(e) => setOpForm({ ...opForm, email: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />

                  {opAuthMethod === 'credentials' && (
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="Senha de acesso (mín. 6 caracteres)"
                      value={opForm.senha}
                      onChange={(e) => setOpForm({ ...opForm, senha: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  )}

                  <select
                    value={opForm.role}
                    onChange={(e) =>
                      setOpForm({
                        ...opForm,
                        role: e.target.value === 'admin' ? 'admin' : 'porteiro',
                      })
                    }
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="porteiro">Porteiro / Vigia (Modo Guarita)</option>
                    <option value="admin">RH / Administração</option>
                  </select>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {opAuthMethod === 'credentials'
                      ? 'Cadastrar Operador'
                      : 'Autorizar Conta Google'}
                  </button>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Operadores cadastrados ({state.operators.length})
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-2.5 px-4">Nome</th>
                        <th className="py-2.5 px-4">CPF / E-mail de Acesso</th>
                        <th className="py-2.5 px-4">Perfil</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4 text-right">Controle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {state.operators.map((op) => {
                        const isSyntheticEmail = op.email.endsWith('@guarita.sentinela.app');
                        return (
                          <tr key={op.id} className="hover:bg-slate-50/80">
                            <td className="py-2.5 px-4 font-medium text-slate-900">{op.nome}</td>
                            <td className="py-2.5 px-4 text-xs text-slate-600">
                              {op.cpf && (
                                <div className="font-mono font-semibold text-slate-800 tabular-nums">
                                  CPF {formatCpf(op.cpf)}
                                </div>
                              )}
                              {!isSyntheticEmail && (
                                <div className="font-mono text-slate-500">{op.email}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-700">
                              {op.role === 'admin' ? 'RH / Administração' : 'Porteiro / Vigia'}
                            </td>
                            <td className="py-2.5 px-4 text-xs">
                              <span
                                className={
                                  op.ativo
                                    ? 'font-semibold text-emerald-700'
                                    : 'font-semibold text-red-700'
                                }
                              >
                                {op.ativo ? 'Ativo' : 'Desativado'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {op.id === user.id ? (
                                  <span className="text-xs text-slate-400 mr-1">Sessão atual</span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleToggleOperator(op)}
                                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-700 cursor-pointer"
                                  >
                                    {op.ativo ? 'Desativar' : 'Reativar'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => openEditOperator(op)}
                                  title="Editar operador"
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                                {op.id !== user.id && (
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => setDeletingOperator(op)}
                                    title="Excluir operador"
                                    className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Excluir</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {state.invites.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-4 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Contas Google pré-autorizadas ({state.invites.length})
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                          <th className="py-2.5 px-4">Nome</th>
                          <th className="py-2.5 px-4">E-mail Google</th>
                          <th className="py-2.5 px-4">Perfil</th>
                          <th className="py-2.5 px-4 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {state.invites.map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-50/80">
                            <td className="py-2.5 px-4 font-medium text-slate-900">{inv.nome}</td>
                            <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                              {inv.email}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-700">
                              {inv.role === 'admin' ? 'RH / Administração' : 'Porteiro / Vigia'}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => openEditInvite(inv)}
                                  title="Editar autorização"
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => setDeletingInvite(inv)}
                                  title="Excluir autorização"
                                  className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Excluir</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Printable QR Badge / Tag Modal */}
      {badgeModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 print:static print:bg-white flex items-center justify-center p-4 print:p-0"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 print:border-0 rounded-xl w-full max-w-sm p-6 print:p-0 space-y-4">
            <div className="flex items-start justify-between gap-4 no-print">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {badgeModal.isTag ? 'Tag Adesivo QR Code (Gráfica)' : 'Credencial QR Code'}
                </p>
                <h3 className="text-base font-bold text-slate-900">{badgeModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setBadgeModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {badgeModal.isTag ? (
              <div className="border border-slate-200 print:border-0 rounded-xl p-6 print:p-2 flex flex-col items-center justify-center gap-5 bg-white">
                <img
                  src={state.companyBranding.logoBase64 || DEFAULT_TAG_LOGO_SRC}
                  alt="Logo"
                  className="h-14 max-w-[220px] object-contain"
                />
                <QrCodeImage
                  value={badgeModal.code}
                  size={220}
                  className="border-0 rounded-none"
                />
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl p-5 flex flex-col items-center text-center bg-slate-50">
                <div className="w-full bg-white/95 rounded-xl p-3 flex flex-col items-center justify-center shadow-sm border border-slate-200/80 mb-3">
                  {state.companyBranding.logoBase64 && (
                    <img
                      src={state.companyBranding.logoBase64}
                      alt="Logo da Empresa"
                      className="h-12 max-w-[180px] object-contain"
                    />
                  )}
                  <span className="text-xs font-extrabold tracking-wider text-slate-900 uppercase mt-1">
                    {state.companyBranding.nome || 'IDENTIFICAÇÃO FUNCIONAL'}
                  </span>
                </div>
                {badgeModal.isEmployee && (
                  <div className="w-24 h-32 mx-auto rounded-lg bg-slate-800 border-2 border-white shadow-md overflow-hidden flex items-center justify-center relative mb-3">
                    {badgeModal.photoBase64 ? (
                      <img
                        src={badgeModal.photoBase64}
                        alt="Foto 3x4"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-slate-400">
                        <User className="w-10 h-10" />
                        <span className="text-[9px] uppercase mt-1">Foto 3x4</span>
                      </div>
                    )}
                  </div>
                )}
                <h4 className="text-base font-bold text-slate-900">{badgeModal.title}</h4>
                <p className="text-xs text-slate-600 mb-4">{badgeModal.subtitle}</p>
                <QrCodeImage value={badgeModal.code} size={180} />
                <p className="font-mono text-sm font-bold text-slate-900 mt-3 tracking-wide">
                  {badgeModal.code}
                </p>
                <div className="mt-3 pt-3 border-t border-slate-200 w-full space-y-1 text-xs text-slate-600">
                  {badgeModal.details.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 no-print">
              <button
                type="button"
                disabled={downloadingBadgePng}
                onClick={handleDownloadBadgePng}
                className="flex-1 min-w-[160px] py-2 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  {downloadingBadgePng
                    ? 'Gerando...'
                    : badgeModal.isTag
                    ? 'Baixar Adesivo PNG (Gráfica)'
                    : 'Baixar PNG (WhatsApp)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir</span>
              </button>
              <button
                type="button"
                onClick={() => setBadgeModal(null)}
                className="py-2 px-3 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Edit Employee Modal */}
      {editingEmployee && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {editingEmployee.qrCode}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Editar funcionário
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateEmployee} className="space-y-3">
              <div className="flex items-center gap-4 p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="w-16 h-[85px] rounded-lg bg-slate-200 border border-slate-300 overflow-hidden flex items-center justify-center shrink-0">
                  {editEmpForm.foto3x4 ? (
                    <img
                      src={editEmpForm.foto3x4}
                      alt="Foto 3x4"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-500">3x4</span>
                  )}
                </div>
                <div className="space-y-1.5 min-w-0">
                  <p className="text-xs font-semibold text-slate-800">Foto 3x4 do Crachá</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPhotoCameraTarget('edit')}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>Tirar Foto 3x4</span>
                    </button>
                    <label className="cursor-pointer bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>Câmera Celular</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => void handleEditEmpPhotoChange(e)}
                        className="hidden"
                      />
                    </label>
                    <label className="cursor-pointer bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span>Galeria</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleEditEmpPhotoChange(e)}
                        className="hidden"
                      />
                    </label>
                    {editEmpForm.foto3x4 && (
                      <button
                        type="button"
                        onClick={() => setEditEmpForm({ ...editEmpForm, foto3x4: '' })}
                        className="px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 border border-red-200 bg-white rounded-lg cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nome completo
                </label>
                <input
                  type="text"
                  required
                  value={editEmpForm.nome}
                  onChange={(e) => setEditEmpForm({ ...editEmpForm, nome: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    CPF (11 números)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={11}
                    inputMode="numeric"
                    value={editEmpForm.cpf}
                    onChange={(e) =>
                      setEditEmpForm({
                        ...editEmpForm,
                        cpf: e.target.value.replace(/\D/g, '').slice(0, 11),
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Matrícula
                  </label>
                  <input
                    type="text"
                    value={editEmpForm.matricula}
                    onChange={(e) =>
                      setEditEmpForm({ ...editEmpForm, matricula: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    WhatsApp
                  </label>
                  <input
                    type="tel"
                    maxLength={20}
                    placeholder="(DDD) 99999-9999"
                    value={editEmpForm.telefone}
                    onChange={(e) =>
                      setEditEmpForm({ ...editEmpForm, telefone: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-600">
                  Profissão / Cargo
                </label>
                <select
                  required={!editCustomCargoMode}
                  value={editCustomCargoMode ? '__OUTRO__' : editEmpForm.cargo}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__OUTRO__') {
                      setEditCustomCargoMode(true);
                      setEditEmpForm({ ...editEmpForm, cargo: '' });
                    } else {
                      setEditCustomCargoMode(false);
                      const matchedGroup = Object.entries(LISTA_PROFISSOES).find(([, items]) =>
                        items.includes(val)
                      )?.[0];
                      const isPrevGroup = Object.keys(LISTA_PROFISSOES).includes(editEmpForm.setor);
                      setEditEmpForm({
                        ...editEmpForm,
                        cargo: val,
                        setor:
                          !editEmpForm.setor || isPrevGroup
                            ? matchedGroup || editEmpForm.setor
                            : editEmpForm.setor,
                      });
                      const inferredRole = getSystemRoleForCargo(val);
                      if (inferredRole) {
                        setEditEmpAccessForm((prev) => ({ ...prev, role: inferredRole }));
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">Selecione a Profissão / Cargo...</option>
                  {Object.entries(LISTA_PROFISSOES).map(([grupo, profissoes]) => (
                    <optgroup key={grupo} label={grupo}>
                      {profissoes.map((prof) => (
                        <option key={prof} value={prof}>
                          {prof}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value="__OUTRO__">Outro cargo (digitar manualmente)</option>
                </select>
                {editCustomCargoMode && (
                  <input
                    type="text"
                    required
                    placeholder="Digite o cargo / função"
                    value={editEmpForm.cargo}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditEmpForm({ ...editEmpForm, cargo: val });
                      const inferredRole = getSystemRoleForCargo(val);
                      if (inferredRole) {
                        setEditEmpAccessForm((prev) => ({ ...prev, role: inferredRole }));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Setor / Obra
                  </label>
                  <input
                    type="text"
                    required
                    value={editEmpForm.setor}
                    onChange={(e) => setEditEmpForm({ ...editEmpForm, setor: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Turno
                  </label>
                  <input
                    type="text"
                    value={editEmpForm.turno}
                    onChange={(e) => setEditEmpForm({ ...editEmpForm, turno: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {getSystemRoleForCargo(editEmpForm.cargo) !== null && (() => {
                const existingOp = state.operators.find(
                  (op) => op.cpf && op.cpf === editEmpForm.cpf
                );
                if (existingOp) {
                  return (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 space-y-0.5">
                      <p className="font-semibold">
                        Acesso ao sistema ativo ({existingOp.role === 'admin' ? 'RH / Administração' : 'Modo Guarita'})
                      </p>
                      <p className="font-mono text-emerald-700">
                        Login: {existingOp.email.endsWith('@guarita.sentinela.app') ? `CPF ${formatCpf(existingOp.cpf)}` : existingOp.email}
                      </p>
                    </div>
                  );
                }
                return (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 space-y-2.5">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editEmpAccessForm.enabled}
                        onChange={(e) =>
                          setEditEmpAccessForm({
                            ...editEmpAccessForm,
                            enabled: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <span className="text-xs font-semibold text-slate-900">
                        Criar acesso ao sistema (E-mail / CPF + Senha)
                      </span>
                    </label>
                    {editEmpAccessForm.enabled && (
                      <div className="space-y-2">
                        <select
                          value={editEmpAccessForm.role}
                          onChange={(e) =>
                            setEditEmpAccessForm({
                              ...editEmpAccessForm,
                              role: e.target.value === 'admin' ? 'admin' : 'porteiro',
                            })
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="porteiro">Modo Guarita (Porteiro / Vigia)</option>
                          <option value="admin">RH / Administração (Painel Admin)</option>
                        </select>
                        <input
                          type="text"
                          inputMode="email"
                          placeholder="E-mail (opcional — deixe em branco para usar só o CPF)"
                          value={editEmpAccessForm.email}
                          onChange={(e) =>
                            setEditEmpAccessForm({ ...editEmpAccessForm, email: e.target.value })
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          placeholder="Senha de acesso (mín. 6 caracteres)"
                          value={editEmpAccessForm.senha}
                          onChange={(e) =>
                            setEditEmpAccessForm({ ...editEmpAccessForm, senha: e.target.value })
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  {submitting ? 'Salvando...' : 'Salvar alterações'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingEmployee(null)}
                  className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Employee Confirmation Modal */}
      {deletingEmployee && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700">Confirmar exclusão</p>
                <h3 className="text-base font-bold text-slate-900">
                  Excluir funcionário
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingEmployee(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1">
              <p className="font-semibold text-slate-900">{deletingEmployee.nome}</p>
              <p className="text-xs text-slate-600 font-mono">
                {deletingEmployee.qrCode} · CPF {formatCpf(deletingEmployee.cpf)}
              </p>
              <p className="text-xs text-slate-500">
                {deletingEmployee.cargo} · {deletingEmployee.setor}
              </p>
            </div>

            <p className="text-xs text-slate-600">
              Esta ação remove o colaborador do quadro ativo e invalida o crachá QR Code na guarita. O histórico na trilha de auditoria será preservado.
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeleteEmployee(deletingEmployee)}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir permanentemente'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeletingEmployee(null)}
                className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Edit Machine Modal */}
      {editingMachine && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {editingMachine.qrCode}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Editar veículo / máquina
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingMachine(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() =>
                    setEditMaqForm((prev) => ({
                      ...prev,
                      tipo: 'maquina',
                      placa: '',
                    }))
                  }
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    editMaqForm.tipo === 'maquina'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Máquina (Horímetro)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditMaqForm((prev) => ({
                      ...prev,
                      tipo: 'frota',
                    }))
                  }
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    editMaqForm.tipo === 'frota'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Frota (KM + Placa)
                </button>
              </div>
            </div>

            <form onSubmit={handleUpdateMachine} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nº Patrimônio / Código
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={30}
                    value={editMaqForm.codigo}
                    onChange={(e) =>
                      setEditMaqForm({ ...editMaqForm, codigo: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {editMaqForm.tipo === 'maquina' ? 'Horímetro' : 'Quilometragem / KM'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editMaqForm.horimetro}
                    onChange={(e) => setEditMaqForm({ ...editMaqForm, horimetro: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Tipo de Máquina / Veículo
                </label>
                {editMaqForm.modoManual || editMaqForm.tipoEquipamento === '__manual__' ? (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={editMaqForm.tipoEquipamentoManual}
                      onChange={(e) =>
                        setEditMaqForm({ ...editMaqForm, tipoEquipamentoManual: e.target.value })
                      }
                      className="flex-1 px-3 py-2 text-sm border border-amber-300 bg-amber-50/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditMaqForm({
                          ...editMaqForm,
                          modoManual: false,
                          tipoEquipamento: '',
                          tipoEquipamentoManual: '',
                        })
                      }
                      className="px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white cursor-pointer"
                    >
                      Lista
                    </button>
                  </div>
                ) : (
                  <select
                    required
                    value={editMaqForm.tipoEquipamento}
                    onChange={(e) => {
                      const nextEquip = e.target.value;
                      if (nextEquip === '__manual__') {
                        setEditMaqForm({ ...editMaqForm, tipoEquipamento: '__manual__' });
                        return;
                      }
                      const nextTipo = nextEquip
                        ? getTipoPatrimonioByCategoria(nextEquip)
                        : editMaqForm.tipo;
                      setEditMaqForm({
                        ...editMaqForm,
                        tipoEquipamento: nextEquip,
                        tipo: nextTipo,
                        placa: nextTipo === 'maquina' ? '' : editMaqForm.placa,
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Selecione o Tipo...</option>
                    {Object.entries(TIPOS_FROTA).map(([grupo, itens]) => (
                      <optgroup key={grupo} label={grupo}>
                        {itens.map((item) => (
                          <option key={`${grupo}-${item}`} value={item}>
                            {item}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value="__manual__">+ Outro (Digitar manualmente...)</option>
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Marca / Fabricante
                  </label>
                  {editMaqForm.modoManual || editMaqForm.marca === '__manual__' ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="Marca (Opcional)"
                        value={editMaqForm.marcaManual}
                        onChange={(e) =>
                          setEditMaqForm({ ...editMaqForm, marcaManual: e.target.value })
                        }
                        className="flex-1 min-w-0 px-3 py-2 text-sm border border-amber-300 bg-amber-50/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditMaqForm({
                            ...editMaqForm,
                            modoManual: false,
                            marca: '',
                            marcaManual: '',
                          })
                        }
                        className="px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white cursor-pointer"
                      >
                        Lista
                      </button>
                    </div>
                  ) : (
                    <select
                      value={editMaqForm.marca}
                      onChange={(e) =>
                        setEditMaqForm({ ...editMaqForm, marca: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">Sem marca</option>
                      {Object.entries(MARCAS_FROTA).map(([grupo, itens]) => (
                        <optgroup key={grupo} label={grupo}>
                          {itens.map((marca) => (
                            <option key={`${grupo}-${marca}`} value={marca}>
                              {marca}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      <option value="__manual__">+ Outra marca...</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Modelo / Equipamento
                  </label>
                  <input
                    type="text"
                    required
                    value={editMaqForm.modelo}
                    onChange={(e) => setEditMaqForm({ ...editMaqForm, modelo: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {editMaqForm.tipo === 'frota' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Placa do veículo
                  </label>
                  <input
                    type="text"
                    placeholder="ABC-1D23"
                    value={editMaqForm.placa}
                    onChange={(e) =>
                      setEditMaqForm({ ...editMaqForm, placa: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Responsável (Opcional)
                  </label>
                  <select
                    value={editMaqForm.responsavel}
                    onChange={(e) =>
                      setEditMaqForm({ ...editMaqForm, responsavel: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Sem responsável fixo</option>
                    {sortedEmployees.map((emp) => (
                      <option key={emp.id} value={emp.nome}>
                        {emp.nome} · {emp.cargo}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Obra / Destino padrão
                  </label>
                  <input
                    type="text"
                    value={editMaqForm.obraPadrao}
                    onChange={(e) =>
                      setEditMaqForm({ ...editMaqForm, obraPadrao: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  {submitting ? 'Salvando...' : 'Salvar alterações'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingMachine(null)}
                  className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Machine Confirmation Modal */}
      {deletingMachine && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700">Confirmar exclusão</p>
                <h3 className="text-base font-bold text-slate-900">Excluir patrimônio</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingMachine(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1">
              <p className="font-semibold text-slate-900">{deletingMachine.nome}</p>
              <p className="text-xs text-slate-600 font-mono">
                {deletingMachine.codigo} · {deletingMachine.qrCode}
              </p>
              <p className="text-xs text-slate-500">{deletingMachine.categoria}</p>
            </div>
            <p className="text-xs text-slate-600">
              Esta ação remove o equipamento/veículo da frota ativa e invalida a Tag QR na guarita. O histórico de auditoria será preservado.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeleteMachine(deletingMachine)}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir permanentemente'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeletingMachine(null)}
                className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Part Release Modal */}
      {editingPart && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {editingPart.qrCode}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Editar NF / liberação de peças e acessórios
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingPart(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdatePart} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Número NF / Guia
                  </label>
                  <input
                    type="text"
                    required
                    value={editPartForm.nf}
                    onChange={(e) => setEditPartForm({ ...editPartForm, nf: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Natureza / Categoria
                  </label>
                  <select
                    value={editPartForm.tipoMaterial}
                    onChange={(e) =>
                      setEditPartForm({ ...editPartForm, tipoMaterial: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Peças e Acessórios">Peças e Acessórios</option>
                    <option value="Peças de Reposição">Peças de Reposição</option>
                    <option value="Pneu">Pneu</option>
                    <option value="Acessórios e Ferramentas">Acessórios e Ferramentas</option>
                    <option value="EPIs e Materiais">EPIs e Materiais</option>
                    <option value="Envio para Garantia / Manutenção">
                      Envio para Garantia / Manutenção
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Responsável pela retirada (Portador)
                  </label>
                  <input
                    type="text"
                    value={editPartForm.responsavelRetirada}
                    onChange={(e) =>
                      setEditPartForm({ ...editPartForm, responsavelRetirada: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Documento / Matrícula do portador
                  </label>
                  <input
                    type="text"
                    value={editPartForm.documentoResponsavel}
                    onChange={(e) =>
                      setEditPartForm({ ...editPartForm, documentoResponsavel: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Destino / Obra / Recebedor
                </label>
                <input
                  type="text"
                  required
                  value={editPartForm.destino}
                  onChange={(e) => setEditPartForm({ ...editPartForm, destino: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Observações para a guarita
                </label>
                <input
                  type="text"
                  value={editPartForm.observacao}
                  onChange={(e) =>
                    setEditPartForm({ ...editPartForm, observacao: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase">Itens da NF</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditPartItems((prev) => [
                        ...prev,
                        { categoria: 'Peça', codigo: '', descricao: '', quantidade: '1 un' },
                      ])
                    }
                    className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                  >
                    + Adicionar item
                  </button>
                </div>
                {editPartItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-slate-200"
                  >
                    <div className="sm:col-span-3">
                      <select
                        value={item.categoria}
                        onChange={(e) =>
                          setEditPartItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, categoria: e.target.value } : row
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="Peça">Peça</option>
                        <option value="Pneu">Pneu</option>
                        <option value="Acessório">Acessório</option>
                        <option value="Ferramenta">Ferramenta</option>
                        <option value="EPI">EPI</option>
                        <option value="Material">Material</option>
                      </select>
                    </div>
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        required
                        placeholder="Descrição *"
                        value={item.descricao}
                        onChange={(e) =>
                          setEditPartItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, descricao: e.target.value } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        required
                        placeholder="Quantidade *"
                        value={item.quantidade}
                        onChange={(e) =>
                          setEditPartItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, quantidade: e.target.value } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={editPartItems.length <= 1}
                        onClick={() =>
                          setEditPartItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                        }
                        className="p-1.5 text-red-600 hover:bg-red-50 disabled:text-slate-300 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  {submitting ? 'Salvando...' : 'Salvar alterações'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingPart(null)}
                  className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Part Confirmation Modal */}
      {deletingPart && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700">Confirmar exclusão</p>
                <h3 className="text-base font-bold text-slate-900">Excluir guia de peças / NF</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingPart(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1">
              <p className="font-semibold text-slate-900">{deletingPart.descricao}</p>
              <p className="text-xs text-slate-600 font-mono">
                {deletingPart.nf} · {deletingPart.qrCode}
              </p>
              <p className="text-xs text-slate-500">
                {deletingPart.quantidade} · {deletingPart.destino}
              </p>
            </div>
            <p className="text-xs text-slate-600">
              Esta ação remove a guia de liberação da listagem. O registro na auditoria será preservado.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeletePart(deletingPart)}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir permanentemente'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeletingPart(null)}
                className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Visitor Modal */}
      {editingVisitor && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {editingVisitor.qrCode}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Editar visitante / terceiro
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingVisitor(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateVisitor} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nome completo
                </label>
                <input
                  type="text"
                  required
                  value={editVisForm.nome}
                  onChange={(e) => setEditVisForm({ ...editVisForm, nome: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    CPF ou RG
                  </label>
                  <input
                    type="text"
                    required
                    value={editVisForm.documento}
                    onChange={(e) =>
                      setEditVisForm({ ...editVisForm, documento: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Empresa terceirizada
                  </label>
                  <input
                    type="text"
                    required
                    value={editVisForm.empresa}
                    onChange={(e) => setEditVisForm({ ...editVisForm, empresa: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Motivo / Setor a visitar
                </label>
                <input
                  type="text"
                  required
                  value={editVisForm.motivo}
                  onChange={(e) => setEditVisForm({ ...editVisForm, motivo: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Responsável interno
                  </label>
                  <input
                    type="text"
                    value={editVisForm.responsavel}
                    onChange={(e) =>
                      setEditVisForm({ ...editVisForm, responsavel: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Placa (opcional)
                  </label>
                  <input
                    type="text"
                    value={editVisForm.placa}
                    onChange={(e) =>
                      setEditVisForm({ ...editVisForm, placa: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Data prevista
                  </label>
                  <input
                    type="text"
                    value={editVisForm.dataPrevista}
                    onChange={(e) =>
                      setEditVisForm({ ...editVisForm, dataPrevista: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  {submitting ? 'Salvando...' : 'Salvar alterações'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingVisitor(null)}
                  className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Visitor Confirmation Modal */}
      {deletingVisitor && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700">Confirmar exclusão</p>
                <h3 className="text-base font-bold text-slate-900">
                  Excluir visitante / terceiro
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingVisitor(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1">
              <p className="font-semibold text-slate-900">{deletingVisitor.nome}</p>
              <p className="text-xs text-slate-600 font-mono">
                {deletingVisitor.qrCode} · Doc. {deletingVisitor.documento}
              </p>
              <p className="text-xs text-slate-500">{deletingVisitor.empresa}</p>
            </div>
            <p className="text-xs text-slate-600">
              Esta ação remove o cadastro e invalida o passe QR na guarita. O histórico na auditoria será preservado.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeleteVisitor(deletingVisitor)}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir permanentemente'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeletingVisitor(null)}
                className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Operator Modal */}
      {editingOperator && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {editingOperator.email.endsWith('@guarita.sentinela.app')
                    ? 'Acesso via CPF + Senha'
                    : editingOperator.email}
                </p>
                <h3 className="text-base font-bold text-slate-900">Editar operador</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingOperator(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateOperator} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nome completo
                </label>
                <input
                  type="text"
                  required
                  value={editOpForm.nome}
                  onChange={(e) => setEditOpForm({ ...editOpForm, nome: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  CPF (11 dígitos)
                </label>
                <input
                  type="text"
                  maxLength={11}
                  inputMode="numeric"
                  placeholder="Opcional se usar e-mail"
                  value={editOpForm.cpf}
                  onChange={(e) =>
                    setEditOpForm({
                      ...editOpForm,
                      cpf: e.target.value.replace(/\D/g, '').slice(0, 11),
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Perfil de acesso
                </label>
                <select
                  disabled={editingOperator.id === user.id}
                  value={editOpForm.role}
                  onChange={(e) =>
                    setEditOpForm({
                      ...editOpForm,
                      role: e.target.value === 'admin' ? 'admin' : 'porteiro',
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="porteiro">Porteiro / Vigia (Modo Guarita)</option>
                  <option value="admin">RH / Administração</option>
                </select>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  {submitting ? 'Salvando...' : 'Salvar alterações'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingOperator(null)}
                  className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Operator Confirmation Modal */}
      {deletingOperator && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700">Confirmar exclusão</p>
                <h3 className="text-base font-bold text-slate-900">Excluir operador</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingOperator(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1">
              <p className="font-semibold text-slate-900">{deletingOperator.nome}</p>
              <p className="text-xs text-slate-600 font-mono">
                {deletingOperator.cpf ? `CPF ${formatCpf(deletingOperator.cpf)} · ` : ''}
                {deletingOperator.email}
              </p>
              <p className="text-xs text-slate-500">
                {deletingOperator.role === 'admin' ? 'RH / Administração' : 'Porteiro / Vigia'}
              </p>
            </div>
            <p className="text-xs text-slate-600">
              Esta ação revoga imediatamente o acesso deste operador ao sistema. O histórico na auditoria será preservado.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeleteOperator(deletingOperator)}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir permanentemente'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeletingOperator(null)}
                className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Google Invite Modal */}
      {editingInvite && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {editingInvite.email}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Editar autorização Google
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingInvite(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateInvite} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nome completo
                </label>
                <input
                  type="text"
                  required
                  value={editInvForm.nome}
                  onChange={(e) => setEditInvForm({ ...editInvForm, nome: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  CPF (opcional, 11 dígitos)
                </label>
                <input
                  type="text"
                  maxLength={11}
                  inputMode="numeric"
                  value={editInvForm.cpf}
                  onChange={(e) =>
                    setEditInvForm({
                      ...editInvForm,
                      cpf: e.target.value.replace(/\D/g, '').slice(0, 11),
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Perfil de acesso
                </label>
                <select
                  value={editInvForm.role}
                  onChange={(e) =>
                    setEditInvForm({
                      ...editInvForm,
                      role: e.target.value === 'admin' ? 'admin' : 'porteiro',
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="porteiro">Porteiro / Vigia (Modo Guarita)</option>
                  <option value="admin">RH / Administração</option>
                </select>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  {submitting ? 'Salvando...' : 'Salvar alterações'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingInvite(null)}
                  className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Google Invite Confirmation Modal */}
      {deletingInvite && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700">Confirmar exclusão</p>
                <h3 className="text-base font-bold text-slate-900">
                  Excluir autorização Google
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingInvite(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1">
              <p className="font-semibold text-slate-900">{deletingInvite.nome}</p>
              <p className="text-xs text-slate-600 font-mono">{deletingInvite.email}</p>
            </div>
            <p className="text-xs text-slate-600">
              Esta ação remove a pré-autorização desta conta Google da lista de acessos.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeleteInvite(deletingInvite)}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir permanentemente'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeletingInvite(null)}
                className="py-2 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      <Camera3x4Modal
        open={photoCameraTarget !== null}
        onClose={() => setPhotoCameraTarget(null)}
        onConfirm={(dataUrl) => {
          if (photoCameraTarget === 'edit') {
            setEditEmpForm((prev) => ({ ...prev, foto3x4: dataUrl }));
            notify('ok', 'Foto 3x4 atualizada! Clique em "Salvar alterações" para enviar.');
          } else {
            setEmpForm((prev) => ({ ...prev, foto3x4: dataUrl }));
            notify('ok', 'Foto 3x4 capturada e pronta para enviar no cadastro.');
          }
          setPhotoCameraTarget(null);
        }}
      />
      <NfDocumentModal
        part={nfModalPart}
        branding={state.companyBranding}
        onClose={() => setNfModalPart(null)}
      />
    </div>
  );
}
