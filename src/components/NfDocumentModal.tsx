import { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileText, Printer, X } from 'lucide-react';
import QRCode from 'qrcode';
import type { CompanyBranding, PartRelease, PartReleaseItem } from '../types';
import { formatDateTime } from '../lib/format';
import { QrCodeImage } from './QrCodeImage';

const DEFAULT_COMPANY_LOGO_SRC =
  '/assets/aistudio/47494c18-77e2-4d3c-8269-76ab7163c820_82364f6d.png';

interface NfDocumentModalProps {
  part: PartRelease | null;
  branding: CompanyBranding;
  onClose: () => void;
  onReleaseAtGate?: (part: PartRelease) => void;
}

function getEffectiveItems(part: PartRelease): PartReleaseItem[] {
  if (part.itens && part.itens.length > 0) return part.itens;
  return [
    {
      categoria: part.tipoMaterial || 'Peça / Acessório',
      descricao: part.descricao,
      quantidade: part.quantidade,
    },
  ];
}

function buildControlKey(part: PartRelease): string {
  const nfDigits = part.nf.replace(/\D/g, '').padStart(9, '0').slice(-9);
  const qrDigits = part.qrCode.replace(/\D/g, '').padStart(6, '0').slice(-6);
  const dt = new Date(part.criadoEm);
  const yy = Number.isNaN(dt.getTime()) ? '26' : String(dt.getFullYear()).slice(-2);
  const mm = Number.isNaN(dt.getTime()) ? '12' : String(dt.getMonth() + 1).padStart(2, '0');
  const raw = `${yy}${mm}00015500001${nfDigits}${qrDigits}000000000000`.slice(0, 44);
  return raw.replace(/(.{4})/g, '$1 ').trim();
}

function buildBarcodePattern(seed: string): number[] {
  const widths: number[] = [];
  for (let i = 0; i < 48; i++) {
    const code = seed.charCodeAt(i % seed.length) + i * 7;
    widths.push((code % 3) + 1);
  }
  return widths;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem'));
    img.src = src;
  });
}

function drawBoxField(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  opts?: { bold?: boolean; fontSize?: number; align?: CanvasTextAlign }
) {
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 9px "DM Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label.toUpperCase(), x + 6, y + 12);

  ctx.fillStyle = '#020617';
  const size = opts?.fontSize ?? 12;
  ctx.font = `${opts?.bold ? 'bold ' : ''}${size}px "DM Sans", sans-serif`;
  const align = opts?.align ?? 'left';
  ctx.textAlign = align;
  const maxChars = Math.max(8, Math.floor((w - 12) / (size * 0.56)));
  const safeVal = (value || '—').slice(0, maxChars);
  const tx = align === 'center' ? x + w / 2 : align === 'right' ? x + w - 6 : x + 6;
  ctx.fillText(safeVal, tx, y + h - 8);
  ctx.textAlign = 'left';
}

async function downloadNfDocumentPng(
  part: PartRelease,
  branding: CompanyBranding
): Promise<void> {
  const items = getEffectiveItems(part);
  const width = 1040;
  const rowH = 30;
  const minTableRows = Math.max(items.length, 4);
  const height = 840 + minTableRows * rowH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível inicializar a exportação da NF.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const m = 28;
  const cw = width - m * 2;
  const empresaNome = (branding.nome || 'EMPRESA CONVENIADA').toUpperCase();
  const controlKey = buildControlKey(part);

  // 1. CANHOTO SUPERIOR
  let y = m;
  const canhotoH = 66;
  const canhotoRightW = 164;
  const canhotoLeftW = cw - canhotoRightW;

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(m, y, canhotoLeftW, 30);
  ctx.fillStyle = '#0f172a';
  ctx.font = '10px "DM Sans", sans-serif';
  const canhotoResumo = `RECEBEMOS DE ${empresaNome} AS PEÇAS E ACESSÓRIOS DA GUIA / NF INDICADA AO LADO. EMISSÃO: ${formatDateTime(part.criadoEm)} · DESTINO: ${part.destino.toUpperCase()}`;
  ctx.fillText(canhotoResumo.slice(0, 128), m + 8, y + 19);

  drawBoxField(ctx, m, y + 30, 220, 36, 'DATA DO RECEBIMENTO', '');
  drawBoxField(
    ctx,
    m + 220,
    y + 30,
    canhotoLeftW - 220,
    36,
    'IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR',
    part.responsavelRetirada || ''
  );

  ctx.strokeStyle = '#0f172a';
  ctx.strokeRect(m + canhotoLeftW, y, canhotoRightW, canhotoH);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 12px "DM Sans", sans-serif';
  ctx.fillText('NF / GUIA', m + canhotoLeftW + canhotoRightW / 2, y + 20);
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(`Nº ${part.nf}`, m + canhotoLeftW + canhotoRightW / 2, y + 40);
  ctx.font = 'bold 11px "DM Sans", sans-serif';
  ctx.fillText('Série 001', m + canhotoLeftW + canhotoRightW / 2, y + 57);
  ctx.textAlign = 'left';

  // Dashed divider
  y += canhotoH + 10;
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(m, y);
  ctx.lineTo(m + cw, y);
  ctx.stroke();
  ctx.restore();
  y += 12;

  // 2. QUADRO PRINCIPAL DANFE (Emitter + Logo | DANFE | Barcode + QR)
  const headerH = 148;
  const col1W = 405;
  const col2W = 175;
  const col3W = cw - col1W - col2W;

  // Left: Emitter + Logo
  ctx.strokeStyle = '#0f172a';
  ctx.strokeRect(m, y, col1W, headerH);

  let logoImg: HTMLImageElement | null = null;
  const logoSrc = branding.logoBase64 || DEFAULT_COMPANY_LOGO_SRC;
  try {
    logoImg = await loadImage(logoSrc);
  } catch {
    if (logoSrc !== DEFAULT_COMPANY_LOGO_SRC) {
      try {
        logoImg = await loadImage(DEFAULT_COMPANY_LOGO_SRC);
      } catch {
        logoImg = null;
      }
    }
  }

  let emitterTextX = m + 12;
  if (logoImg) {
    const boxSize = 86;
    const scale = Math.min(boxSize / logoImg.width, boxSize / logoImg.height);
    const lw = logoImg.width * scale;
    const lh = logoImg.height * scale;
    ctx.drawImage(
      logoImg,
      m + 12 + (boxSize - lw) / 2,
      y + (headerH - lh) / 2,
      lw,
      lh
    );
    emitterTextX = m + 110;
  }

  ctx.fillStyle = '#020617';
  ctx.font = 'bold 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(empresaNome.slice(0, 30), emitterTextX, y + 36);
  ctx.fillStyle = '#334155';
  ctx.font = '11px "DM Sans", sans-serif';
  ctx.fillText('CONTROLE DE PATRIMÔNIO E FROTA', emitterTextX, y + 58);
  ctx.fillText('Setor Emissor: Administração / Almoxarifado', emitterTextX, y + 78);
  ctx.fillText(`Autorizado por: ${part.autorizadoPor}`.slice(0, 38), emitterTextX, y + 98);
  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  ctx.fillText(`Código Portaria: ${part.qrCode}`, emitterTextX, y + 122);

  // Center: DANFE
  const col2X = m + col1W;
  ctx.strokeRect(col2X, y, col2W, headerH);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('DANFE', col2X + col2W / 2, y + 24);
  ctx.font = '10px "DM Sans", sans-serif';
  ctx.fillText('Documento Auxiliar de', col2X + col2W / 2, y + 40);
  ctx.fillText('Saída de Peças e Materiais', col2X + col2W / 2, y + 52);

  ctx.textAlign = 'left';
  ctx.font = 'bold 10px "DM Sans", sans-serif';
  ctx.fillText('0 - ENTRADA', col2X + 16, y + 72);
  ctx.fillText('1 - SAÍDA', col2X + 16, y + 86);
  ctx.strokeRect(col2X + col2W - 44, y + 64, 24, 24);
  ctx.textAlign = 'center';
  ctx.font = 'bold 14px "DM Sans", sans-serif';
  ctx.fillText('1', col2X + col2W - 32, y + 81);

  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(`Nº ${part.nf}`, col2X + col2W / 2, y + 110);
  ctx.font = 'bold 11px "DM Sans", sans-serif';
  ctx.fillText('SÉRIE 001', col2X + col2W / 2, y + 127);
  ctx.fillText('FOLHA 1/1', col2X + col2W / 2, y + 141);
  ctx.textAlign = 'left';

  // Right: Barcode + QR + Key
  const col3X = col2X + col2W;
  ctx.strokeRect(col3X, y, col3W, 64);
  const bars = buildBarcodePattern(`${part.nf}-${part.qrCode}`);
  let bx = col3X + 14;
  for (let i = 0; i < bars.length && bx < col3X + col3W - 84; i++) {
    const bw = bars[i] * 2.1;
    if (i % 2 === 0) {
      ctx.fillStyle = '#020617';
      ctx.fillRect(bx, y + 10, bw, 44);
    }
    bx += bw + 1.4;
  }

  const qrUrl = await QRCode.toDataURL(part.qrCode, {
    width: 140,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  const qrImg = await loadImage(qrUrl);
  ctx.drawImage(qrImg, col3X + col3W - 62, y + 4, 56, 56);

  drawBoxField(ctx, col3X, y + 64, col3W, 38, 'CHAVE DE ACESSO / CONTROLE', controlKey, {
    bold: true,
    fontSize: 10,
    align: 'center',
  });

  ctx.strokeStyle = '#0f172a';
  ctx.strokeRect(col3X, y + 102, col3W, 46);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#334155';
  ctx.font = '10px "DM Sans", sans-serif';
  ctx.fillText(`Conferência digital na Portaria · Código ${part.qrCode}`, col3X + col3W / 2, y + 121);
  ctx.fillStyle = part.status === 'liberado' ? '#047857' : '#b45309';
  ctx.font = 'bold 10px "DM Sans", sans-serif';
  ctx.fillText(
    part.status === 'liberado'
      ? 'STATUS: CONFERIDO E LIBERADO NA PORTARIA'
      : 'STATUS: ENVIADA DIGITALMENTE · AGUARDANDO CONFERÊNCIA',
    col3X + col3W / 2,
    y + 137
  );
  ctx.textAlign = 'left';
  y += headerH;

  // Natureza + Protocolo
  drawBoxField(
    ctx,
    m,
    y,
    580,
    36,
    'NATUREZA DA OPERAÇÃO',
    (part.tipoMaterial || 'LIBERAÇÃO DE PEÇAS E ACESSÓRIOS').toUpperCase(),
    { bold: true, fontSize: 11 }
  );
  drawBoxField(
    ctx,
    m + 580,
    y,
    cw - 580,
    36,
    'PROTOCOLO PORTARIA',
    part.status === 'liberado'
      ? `LIBERADO EM ${formatDateTime(part.liberadoEm)}`
      : `PENDENTE · ${part.qrCode}`,
    { bold: true, fontSize: 11 }
  );
  y += 36;

  drawBoxField(ctx, m, y, 320, 36, 'CÓDIGO QR PORTARIA', part.qrCode, { bold: true });
  drawBoxField(ctx, m + 320, y, 320, 36, 'RESUMO / VOLUMES', part.quantidade);
  drawBoxField(ctx, m + 640, y, cw - 640, 36, 'AUTORIZADO POR', part.autorizadoPor);
  y += 48;

  // 3. DESTINATÁRIO / PORTADOR
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 10px "DM Sans", sans-serif';
  ctx.fillText('DESTINATÁRIO / PORTADOR DA CARGA', m, y);
  y += 6;
  drawBoxField(ctx, m, y, 540, 36, 'DESTINO / OBRA / RECEBEDOR', part.destino, { bold: true });
  drawBoxField(
    ctx,
    m + 540,
    y,
    220,
    36,
    'DOC. / MATRÍCULA PORTADOR',
    part.documentoResponsavel || '—'
  );
  drawBoxField(ctx, m + 760, y, cw - 760, 36, 'DATA DA EMISSÃO', formatDateTime(part.criadoEm));
  y += 36;
  drawBoxField(
    ctx,
    m,
    y,
    540,
    36,
    'RESPONSÁVEL PELA RETIRADA (PORTADOR)',
    part.responsavelRetirada || 'Apresentante na portaria',
    { bold: true }
  );
  drawBoxField(
    ctx,
    m + 540,
    y,
    220,
    36,
    'NATUREZA DO MATERIAL',
    part.tipoMaterial || 'Peças e Acessórios'
  );
  drawBoxField(
    ctx,
    m + 760,
    y,
    cw - 760,
    36,
    'DATA DA SAÍDA',
    part.status === 'liberado' ? formatDateTime(part.liberadoEm) : 'Aguardando portaria'
  );
  y += 48;

  // 4. TRANSPORTADOR / CONFERÊNCIA
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 10px "DM Sans", sans-serif';
  ctx.fillText('TRANSPORTADOR / VOLUMES TRANSPORTADOS E CONFERÊNCIA', m, y);
  y += 6;
  drawBoxField(
    ctx,
    m,
    y,
    430,
    36,
    'NOME / PORTADOR',
    part.responsavelRetirada || 'Apresentante na portaria'
  );
  drawBoxField(ctx, m + 430, y, 180, 36, 'MODALIDADE', '0 - CONTROLE INTERNO');
  drawBoxField(ctx, m + 610, y, 160, 36, 'PLACA DO VEÍCULO', part.placaTransporte || '—');
  drawBoxField(
    ctx,
    m + 770,
    y,
    cw - 770,
    36,
    'STATUS',
    part.status === 'liberado' ? 'LIBERADO' : 'PENDENTE',
    { bold: true }
  );
  y += 36;
  drawBoxField(
    ctx,
    m,
    y,
    250,
    36,
    'QUANTIDADE DE ITENS',
    `${items.length} (${part.quantidade})`
  );
  drawBoxField(
    ctx,
    m + 250,
    y,
    360,
    36,
    'ESPÉCIE',
    part.tipoMaterial || 'Peças e Acessórios'
  );
  drawBoxField(
    ctx,
    m + 610,
    y,
    cw - 610,
    36,
    'CONFERIDO NA PORTARIA POR',
    part.conferidoPor || 'Pendente de conferência física'
  );
  y += 48;

  // 5. DADOS DOS PRODUTOS / PEÇAS E ACESSÓRIOS
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 10px "DM Sans", sans-serif';
  ctx.fillText('DADOS DOS PRODUTOS / PEÇAS E ACESSÓRIOS', m, y);
  y += 6;

  const tCols = [120, 470, 140, 120, cw - 850];
  const tHeaders = ['CÓD. PRODUTO', 'DESCRIÇÃO DA PEÇA / ACESSÓRIO', 'CATEGORIA', 'QTD.', 'VISTO PORTARIA'];
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(m, y, cw, 26);
  ctx.strokeStyle = '#0f172a';
  ctx.strokeRect(m, y, cw, 26);
  let cx = m;
  for (let i = 0; i < tCols.length; i++) {
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx, y + 26 + minTableRows * rowH);
      ctx.stroke();
    }
    ctx.fillStyle = '#020617';
    ctx.font = 'bold 9px "DM Sans", sans-serif';
    ctx.fillText(tHeaders[i], cx + 6, y + 17);
    cx += tCols[i];
  }
  y += 26;

  ctx.strokeStyle = '#0f172a';
  ctx.strokeRect(m, y, cw, minTableRows * rowH);
  for (let r = 0; r < minTableRows; r++) {
    const ry = y + r * rowH;
    if (r > 0) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(m, ry);
      ctx.lineTo(m + cw, ry);
      ctx.stroke();
    }
    const item = items[r];
    if (item) {
      let rx = m;
      ctx.fillStyle = '#0f172a';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText((item.codigo || String(r + 1).padStart(3, '0')).slice(0, 14), rx + 6, ry + 19);
      rx += tCols[0];

      ctx.font = '11px "DM Sans", sans-serif';
      ctx.fillText(item.descricao.slice(0, 62), rx + 6, ry + 19);
      rx += tCols[1];

      ctx.fillText((item.categoria || 'Peça').slice(0, 16), rx + 6, ry + 19);
      rx += tCols[2];

      ctx.font = 'bold 11px "DM Sans", sans-serif';
      ctx.fillText(item.quantidade.slice(0, 14), rx + 6, ry + 19);
      rx += tCols[3];

      ctx.font = '11px "DM Sans", sans-serif';
      ctx.fillText(part.status === 'liberado' ? '✓ Conferido' : '[  ] Conferido', rx + 8, ry + 19);
    }
  }
  y += minTableRows * rowH + 14;

  // 6. DADOS ADICIONAIS
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 10px "DM Sans", sans-serif';
  ctx.fillText('DADOS ADICIONAIS', m, y);
  y += 6;
  const addW = 600;
  ctx.strokeStyle = '#0f172a';
  ctx.strokeRect(m, y, addW, 74);
  ctx.strokeRect(m + addW, y, cw - addW, 74);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 9px "DM Sans", sans-serif';
  ctx.fillText('INFORMAÇÕES COMPLEMENTARES', m + 8, y + 14);
  ctx.fillText('RESERVADO À PORTARIA / VISTO', m + addW + 8, y + 14);

  ctx.fillStyle = '#0f172a';
  ctx.font = '11px "DM Sans", sans-serif';
  const obsLine =
    part.observacao ||
    'Apresentar esta guia impressa na portaria para conferência física junto à guia digital.';
  ctx.fillText(obsLine.slice(0, 82), m + 8, y + 34);
  if (part.observacaoPortaria) {
    ctx.fillText(`Portaria: ${part.observacaoPortaria}`.slice(0, 82), m + 8, y + 52);
  }

  ctx.font = '10px "DM Sans", sans-serif';
  ctx.fillText(
    `Portador: ${part.responsavelRetirada || '____________________________'}`.slice(0, 46),
    m + addW + 8,
    y + 38
  );
  ctx.fillText(
    `Porteiro: ${part.conferidoPor || '_____________________________'}`.slice(0, 46),
    m + addW + 8,
    y + 60
  );
  y += 90;

  ctx.fillStyle = '#475569';
  ctx.font = '10px "DM Sans", sans-serif';
  ctx.fillText(`DATA E HORA DA IMPRESSÃO: ${formatDateTime(new Date().toISOString())}`, m, y);
  ctx.textAlign = 'right';
  ctx.fillText(`${empresaNome} · Controle de Portaria`, m + cw, y);
  ctx.textAlign = 'left';

  const safeNf = part.nf.replace(/[^a-zA-Z0-9_-]/g, '-');
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `DANFE-${safeNf}-${part.qrCode}.png`;
  link.click();
}

export function NfDocumentModal({
  part,
  branding,
  onClose,
  onReleaseAtGate,
}: NfDocumentModalProps) {
  const [downloading, setDownloading] = useState(false);

  const barcodeBars = useMemo(
    () => (part ? buildBarcodePattern(`${part.nf}-${part.qrCode}`) : []),
    [part]
  );

  if (!part) return null;

  const items = getEffectiveItems(part);
  const empresaNome = (branding.nome || 'EMPRESA CONVENIADA').toUpperCase();
  const logoSrc = branding.logoBase64 || DEFAULT_COMPANY_LOGO_SRC;
  const controlKey = buildControlKey(part);

  async function handleDownloadPng() {
    if (!part) return;
    setDownloading(true);
    try {
      await downloadNfDocumentPng(part, branding);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 print:static print:bg-white flex items-center justify-center p-2 sm:p-4 print:p-0"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-300 print:border-0 rounded-xl w-full max-w-5xl print:max-w-none overflow-hidden shadow-2xl print:shadow-none flex flex-col max-h-[94vh] print:max-h-none">
        {/* Top Modal Bar */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">
              DANFE / Guia de Liberação · {part.nf}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Printable DANFE Document */}
        <div className="p-4 sm:p-6 overflow-y-auto print:overflow-visible print:p-0 bg-white text-slate-950">
          <div className="max-w-[960px] mx-auto space-y-2.5 text-[11px] leading-tight">
            {/* 1. CANHOTO SUPERIOR */}
            <div className="grid grid-cols-12 border border-slate-900">
              <div className="col-span-12 sm:col-span-10 sm:border-r border-slate-900 flex flex-col">
                <div className="px-2 py-1.5 border-b border-slate-900 text-[10px] leading-snug">
                  RECEBEMOS DE <strong>{empresaNome}</strong> OS PRODUTOS, PEÇAS E ACESSÓRIOS
                  CONSTANTES DA GUIA / NF INDICADA AO LADO. EMISSÃO:{' '}
                  <strong>{formatDateTime(part.criadoEm)}</strong> · DESTINO:{' '}
                  <strong>{part.destino.toUpperCase()}</strong>
                  {part.responsavelRetirada
                    ? ` · PORTADOR: ${part.responsavelRetirada.toUpperCase()}`
                    : ''}
                </div>
                <div className="grid grid-cols-12">
                  <div className="col-span-4 border-r border-slate-900 px-2 pt-1 pb-4">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      DATA DO RECEBIMENTO
                    </span>
                  </div>
                  <div className="col-span-8 px-2 pt-1 pb-4">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR
                    </span>
                    {part.responsavelRetirada && (
                      <span className="text-[10px] font-medium text-slate-700">
                        {part.responsavelRetirada}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="col-span-12 sm:col-span-2 border-t sm:border-t-0 border-slate-900 px-2 py-2 flex flex-col items-center justify-center text-center">
                <span className="text-xs font-extrabold uppercase">NF-e / GUIA</span>
                <span className="font-mono text-xs font-extrabold mt-0.5">Nº {part.nf}</span>
                <span className="text-[10px] font-bold mt-0.5">Série 001</span>
              </div>
            </div>

            {/* Cut line */}
            <div className="border-b-2 border-dashed border-slate-500 my-1" />

            {/* 2. CABEÇALHO PRINCIPAL DANFE */}
            <div className="border border-slate-900">
              <div className="grid grid-cols-12">
                {/* Emitter + Logo */}
                <div className="col-span-12 md:col-span-5 md:border-r border-slate-900 p-2.5 flex items-center gap-3">
                  <div className="w-20 h-20 border border-slate-200 rounded bg-white p-1 flex items-center justify-center shrink-0">
                    <img
                      src={logoSrc}
                      alt="Logo da Empresa"
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-extrabold uppercase text-slate-950 leading-tight">
                      {empresaNome}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-700">
                      CONTROLE DE PATRIMÔNIO, PEÇAS E FROTA
                    </p>
                    <p className="text-[10px] text-slate-600">
                      Setor Emissor: Administração / Almoxarifado
                    </p>
                    <p className="text-[10px] text-slate-700">
                      Autorizado por: <strong>{part.autorizadoPor}</strong>
                    </p>
                    <p className="font-mono text-[10px] font-bold text-slate-900 pt-0.5">
                      Cód. Portaria: {part.qrCode}
                    </p>
                  </div>
                </div>

                {/* Center DANFE Box */}
                <div className="col-span-12 md:col-span-2 border-t md:border-t-0 md:border-r border-slate-900 p-2 flex flex-col items-center justify-between text-center gap-1.5">
                  <div>
                    <p className="text-sm font-extrabold tracking-wide">DANFE</p>
                    <p className="text-[9px] text-slate-700 leading-tight">
                      Documento Auxiliar de Saída de Materiais
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[9px] font-bold text-left">
                    <div>
                      <p>0 - ENTRADA</p>
                      <p>1 - SAÍDA</p>
                    </div>
                    <div className="w-6 h-6 border border-slate-900 flex items-center justify-center text-xs font-extrabold">
                      1
                    </div>
                  </div>
                  <div className="leading-tight">
                    <p className="font-mono text-xs font-extrabold">Nº {part.nf}</p>
                    <p className="text-[10px] font-bold">SÉRIE 001</p>
                    <p className="text-[10px] font-bold">FOLHA 1/1</p>
                  </div>
                </div>

                {/* Right Barcode + QR + Key */}
                <div className="col-span-12 md:col-span-5 border-t md:border-t-0 border-slate-900 flex flex-col">
                  <div className="p-2 border-b border-slate-900 flex items-center gap-2.5">
                    <div className="flex-1 h-12 flex items-stretch justify-between gap-[1.5px] overflow-hidden">
                      {barcodeBars.map((w, idx) => (
                        <span
                          key={idx}
                          className={idx % 2 === 0 ? 'bg-slate-950 h-full' : 'bg-transparent h-full'}
                          style={{ width: `${w * 2}px`, flexShrink: 0 }}
                        />
                      ))}
                    </div>
                    <QrCodeImage
                      value={part.qrCode}
                      size={56}
                      className="border-0 rounded-none shrink-0"
                    />
                  </div>
                  <div className="px-2 py-1 border-b border-slate-900">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      CHAVE DE ACESSO / CONTROLE PORTARIA
                    </span>
                    <p className="font-mono text-[10px] sm:text-[11px] font-bold tracking-tight text-slate-950 text-center">
                      {controlKey}
                    </p>
                  </div>
                  <div className="px-2 py-1.5 text-center text-[9px] leading-snug">
                    <p className="text-slate-700">
                      Conferência digital ativa na Portaria · Código{' '}
                      <strong className="font-mono">{part.qrCode}</strong>
                    </p>
                    <p
                      className={`font-bold mt-0.5 ${
                        part.status === 'liberado' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {part.status === 'liberado'
                        ? 'STATUS: CONFERIDO E LIBERADO NA PORTARIA'
                        : 'STATUS: ENVIADA DIGITALMENTE · AGUARDANDO CONFERÊNCIA'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Natureza & Protocolo */}
              <div className="grid grid-cols-12 border-t border-slate-900">
                <div className="col-span-12 sm:col-span-7 sm:border-r border-slate-900 px-2 py-1">
                  <span className="block text-[8px] font-bold uppercase text-slate-700">
                    NATUREZA DA OPERAÇÃO
                  </span>
                  <span className="font-bold uppercase text-[11px]">
                    {part.tipoMaterial || 'LIBERAÇÃO DE PEÇAS E ACESSÓRIOS'}
                  </span>
                </div>
                <div className="col-span-12 sm:col-span-5 border-t sm:border-t-0 border-slate-900 px-2 py-1">
                  <span className="block text-[8px] font-bold uppercase text-slate-700">
                    PROTOCOLO DE AUTORIZAÇÃO / PORTARIA
                  </span>
                  <span className="font-mono font-bold text-[11px]">
                    {part.status === 'liberado'
                      ? `LIBERADO · ${formatDateTime(part.liberadoEm)}`
                      : `PENDENTE PORTARIA · ${part.qrCode}`}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-12 border-t border-slate-900">
                <div className="col-span-4 border-r border-slate-900 px-2 py-1">
                  <span className="block text-[8px] font-bold uppercase text-slate-700">
                    CÓDIGO QR PORTARIA
                  </span>
                  <span className="font-mono font-bold">{part.qrCode}</span>
                </div>
                <div className="col-span-4 border-r border-slate-900 px-2 py-1">
                  <span className="block text-[8px] font-bold uppercase text-slate-700">
                    RESUMO / VOLUMES
                  </span>
                  <span className="font-semibold">{part.quantidade}</span>
                </div>
                <div className="col-span-4 px-2 py-1">
                  <span className="block text-[8px] font-bold uppercase text-slate-700">
                    AUTORIZADO POR
                  </span>
                  <span className="font-semibold">{part.autorizadoPor}</span>
                </div>
              </div>
            </div>

            {/* 3. DESTINATÁRIO / PORTADOR */}
            <div>
              <p className="text-[9px] font-extrabold uppercase tracking-wide mb-0.5">
                DESTINATÁRIO / PORTADOR DA CARGA
              </p>
              <div className="border border-slate-900">
                <div className="grid grid-cols-12 border-b border-slate-900">
                  <div className="col-span-12 sm:col-span-6 sm:border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      DESTINO / OBRA / RECEBEDOR
                    </span>
                    <span className="font-bold">{part.destino}</span>
                  </div>
                  <div className="col-span-6 sm:col-span-3 border-t sm:border-t-0 border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      DOC. / MATRÍCULA PORTADOR
                    </span>
                    <span className="font-mono">{part.documentoResponsavel || '—'}</span>
                  </div>
                  <div className="col-span-6 sm:col-span-3 border-t sm:border-t-0 border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      DATA DA EMISSÃO
                    </span>
                    <span className="font-mono tabular-nums">{formatDateTime(part.criadoEm)}</span>
                  </div>
                </div>
                <div className="grid grid-cols-12">
                  <div className="col-span-12 sm:col-span-6 sm:border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      RESPONSÁVEL PELA RETIRADA (PORTADOR)
                    </span>
                    <span className="font-semibold">
                      {part.responsavelRetirada || 'Apresentante na portaria'}
                    </span>
                  </div>
                  <div className="col-span-6 sm:col-span-3 border-t sm:border-t-0 border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      NATUREZA DO MATERIAL
                    </span>
                    <span>{part.tipoMaterial || 'Peças e Acessórios'}</span>
                  </div>
                  <div className="col-span-6 sm:col-span-3 border-t sm:border-t-0 border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      DATA / HORA DA SAÍDA
                    </span>
                    <span className="font-mono tabular-nums">
                      {part.status === 'liberado'
                        ? formatDateTime(part.liberadoEm)
                        : 'Aguardando portaria'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. TRANSPORTADOR / VOLUMES TRANSPORTADOS */}
            <div>
              <p className="text-[9px] font-extrabold uppercase tracking-wide mb-0.5">
                TRANSPORTADOR / VOLUMES TRANSPORTADOS E CONFERÊNCIA
              </p>
              <div className="border border-slate-900">
                <div className="grid grid-cols-12 border-b border-slate-900">
                  <div className="col-span-12 sm:col-span-5 sm:border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      NOME / PORTADOR / MOTORISTA
                    </span>
                    <span>{part.responsavelRetirada || 'Apresentante na portaria'}</span>
                  </div>
                  <div className="col-span-6 sm:col-span-3 border-t sm:border-t-0 border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      MODALIDADE
                    </span>
                    <span>0 - CONTROLE INTERNO</span>
                  </div>
                  <div className="col-span-3 sm:col-span-2 border-t sm:border-t-0 border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      PLACA DO VEÍCULO
                    </span>
                    <span className="font-mono">{part.placaTransporte || '—'}</span>
                  </div>
                  <div className="col-span-3 sm:col-span-2 border-t sm:border-t-0 border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      STATUS PORTARIA
                    </span>
                    <span className="font-bold">
                      {part.status === 'liberado' ? 'LIBERADO' : 'PENDENTE'}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-12">
                  <div className="col-span-4 sm:col-span-3 border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      QUANTIDADE DE ITENS
                    </span>
                    <span className="font-semibold">
                      {items.length} ({part.quantidade})
                    </span>
                  </div>
                  <div className="col-span-4 sm:col-span-4 border-r border-slate-900 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      ESPÉCIE
                    </span>
                    <span>{part.tipoMaterial || 'Peças e Acessórios'}</span>
                  </div>
                  <div className="col-span-4 sm:col-span-5 px-2 py-1">
                    <span className="block text-[8px] font-bold uppercase text-slate-700">
                      CONFERIDO NA PORTARIA POR
                    </span>
                    <span className="font-semibold">
                      {part.conferidoPor || 'Aguardando conferência física'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 5. DADOS DOS PRODUTOS / PEÇAS E ACESSÓRIOS */}
            <div>
              <p className="text-[9px] font-extrabold uppercase tracking-wide mb-0.5">
                DADOS DOS PRODUTOS / PEÇAS E ACESSÓRIOS
              </p>
              <div className="border border-slate-900 overflow-x-auto">
                <table className="w-full border-collapse text-left text-[10px]">
                  <thead>
                    <tr className="border-b border-slate-900 bg-slate-50 font-bold uppercase text-[8px] text-slate-800">
                      <th className="py-1.5 px-2 border-r border-slate-900 w-24">CÓD. PRODUTO</th>
                      <th className="py-1.5 px-2 border-r border-slate-900">
                        DESCRIÇÃO DO PRODUTO / PEÇA / ACESSÓRIO
                      </th>
                      <th className="py-1.5 px-2 border-r border-slate-900 w-28">CATEGORIA</th>
                      <th className="py-1.5 px-2 border-r border-slate-900 w-24 text-right">
                        QTDE.
                      </th>
                      <th className="py-1.5 px-2 w-28 text-center">VISTO PORTARIA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, idx) => (
                      <tr
                        key={`${item.descricao}-${idx}`}
                        className="border-b border-slate-300 last:border-b-0"
                      >
                        <td className="py-1.5 px-2 border-r border-slate-900 font-mono text-slate-700">
                          {item.codigo || String(idx + 1).padStart(3, '0')}
                        </td>
                        <td className="py-1.5 px-2 border-r border-slate-900 font-medium text-slate-950">
                          {item.descricao}
                        </td>
                        <td className="py-1.5 px-2 border-r border-slate-900 text-slate-700">
                          {item.categoria || 'Peça'}
                        </td>
                        <td className="py-1.5 px-2 border-r border-slate-900 text-right font-bold">
                          {item.quantidade}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono">
                          {part.status === 'liberado' ? '✓ Conferido' : '[ ] Conferido'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 6. DADOS ADICIONAIS */}
            <div>
              <p className="text-[9px] font-extrabold uppercase tracking-wide mb-0.5">
                DADOS ADICIONAIS
              </p>
              <div className="grid grid-cols-12 border border-slate-900 min-h-[72px]">
                <div className="col-span-12 sm:col-span-7 sm:border-r border-slate-900 p-2">
                  <span className="block text-[8px] font-bold uppercase text-slate-700 mb-1">
                    INFORMAÇÕES COMPLEMENTARES
                  </span>
                  <p className="text-[10px] text-slate-800 leading-snug">
                    {part.observacao ||
                      'Apresentar esta guia impressa na portaria para conferência física junto à guia digital.'}
                  </p>
                  {part.observacaoPortaria && (
                    <p className="text-[10px] font-medium text-emerald-800 mt-1">
                      Conferência Portaria: {part.observacaoPortaria}
                    </p>
                  )}
                </div>
                <div className="col-span-12 sm:col-span-5 border-t sm:border-t-0 border-slate-900 p-2 flex flex-col justify-between">
                  <span className="block text-[8px] font-bold uppercase text-slate-700">
                    RESERVADO À PORTARIA / VISTO
                  </span>
                  <div className="space-y-2 pt-2 text-[10px] text-slate-700">
                    <p>
                      Portador:{' '}
                      <span className="font-semibold">
                        {part.responsavelRetirada || '__________________________________'}
                      </span>
                    </p>
                    <p>
                      Porteiro / Vigia:{' '}
                      <span className="font-semibold">
                        {part.conferidoPor || '_____________________________'}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer line */}
            <div className="flex items-center justify-between text-[9px] text-slate-600 pt-0.5">
              <span>DATA E HORA DA IMPRESSÃO: {formatDateTime(new Date().toISOString())}</span>
              <span>{empresaNome} · Controle de Portaria</span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2 no-print">
          {part.status === 'pendente' && onReleaseAtGate && (
            <button
              type="button"
              onClick={() => onReleaseAtGate(part)}
              className="py-2 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer mr-auto"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Conferir e Liberar na Portaria</span>
            </button>
          )}
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPng}
            className="py-2 px-3.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white text-xs sm:text-sm font-medium rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{downloading ? 'Gerando...' : 'Baixar NF (PNG)'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir DANFE / NF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-3.5 border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-medium rounded-lg cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
