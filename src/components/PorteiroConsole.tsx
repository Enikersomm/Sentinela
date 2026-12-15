import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  FileText,
  HardHat,
  Lock,
  LogIn,
  LogOut,
  PackageCheck,
  QrCode,
  Search,
  Shield,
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
  AuthUser,
  Machine,
  PartRelease,
  ScanMatch,
} from '../types';
import {
  createWalkinVisitorGateFs,
  findScanMatch,
  moveMachineGateFs,
  registerGuardShiftFs,
  registerWorkshopArrivalGateFs,
  releasePartGateFs,
  stepVisitorGateFs,
  toggleEmployeeGateFs,
} from '../lib/firestoreService';
import { formatCpf, formatDateTime, formatTime } from '../lib/format';
import { getTipoPatrimonioFromMachine } from '../constants/catalogs';
import { QrScannerPanel } from './QrScannerPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { NfDocumentModal } from './NfDocumentModal';

type PorteiroTab = 'qr_ponto' | 'frota' | 'terceiros' | 'pecas';

interface PorteiroConsoleProps {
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

export function PorteiroConsole({
  user,
  state,
  onFatalError,
  onLogout,
}: PorteiroConsoleProps) {
  const [activeTab, setActiveTab] = useState<PorteiroTab>('qr_ponto');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [scanCode, setScanCode] = useState<string | null>(null);
  const [scanLoading, setScanLoading] = useState(false);

  const [empFilter, setEmpFilter] = useState('');
  const [fleetFilter, setFleetFilter] = useState('');

  const [machineModal, setMachineModal] = useState<Machine | null>(null);
  const [customDriverMode, setCustomDriverMode] = useState(false);
  const [moveForm, setMoveForm] = useState({ motorista: '', destinoObra: '', horimetro: '' });

  const [workshopModalOpen, setWorkshopModalOpen] = useState(false);
  const [workshopForm, setWorkshopForm] = useState({
    patrimonioOuPlaca: '',
    modalidade: 'Embarcada (Carreta Prancha)',
    origem: '',
    transportePlaca: '',
    horimetro: '0',
    defeito: '',
  });

  const [partModal, setPartModal] = useState<PartRelease | null>(null);
  const [nfViewPart, setNfViewPart] = useState<PartRelease | null>(null);
  const [releaseForm, setReleaseForm] = useState({ placaTransporte: '', observacaoPortaria: '' });

  const [showWalkin, setShowWalkin] = useState(false);
  const [walkinForm, setWalkinForm] = useState({
    nome: '',
    documento: '',
    empresa: '',
    motivo: '',
    responsavel: '',
    placa: '',
  });

  const isOnShift = state.activeGuard?.operatorId === user.id;

  const scanMatch: ScanMatch | null = useMemo(() => {
    if (!scanCode) return null;
    try {
      return findScanMatch(state, scanCode);
    } catch {
      return null;
    }
  }, [state, scanCode]);

  const summary = useMemo(() => {
    const funcDentro = state.employees.filter((e) => e.status === 'dentro').length;
    const maqObra = state.machines.filter((m) => m.status === 'obra').length;
    const visAguardando = state.visitors.filter((v) => v.status === 'aguardando').length;
    const visDentro = state.visitors.filter((v) => v.status === 'dentro').length;
    const pecasPendentes = state.parts.filter((p) => p.status === 'pendente').length;
    return { funcDentro, maqObra, visAguardando, visDentro, pecasPendentes };
  }, [state]);

  const filteredEmployees = useMemo(() => {
    const q = empFilter.trim().toLowerCase();
    if (!q) return state.employees;
    return state.employees.filter(
      (e) =>
        e.nome.toLowerCase().includes(q) ||
        e.qrCode.toLowerCase().includes(q) ||
        e.setor.toLowerCase().includes(q)
    );
  }, [state.employees, empFilter]);

  const filteredMachines = useMemo(() => {
    const q = fleetFilter.trim().toLowerCase();
    if (!q) return state.machines;
    return state.machines.filter(
      (m) =>
        m.nome.toLowerCase().includes(q) ||
        m.codigo.toLowerCase().includes(q) ||
        m.placa.toLowerCase().includes(q)
    );
  }, [state.machines, fleetFilter]);

  function notify(type: 'ok' | 'err', text: string) {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }

  function handleActionError(err: unknown, fallback: string) {
    if (isStructuredFirestoreError(err)) {
      onFatalError(err as Error);
      return;
    }
    notify('err', err instanceof Error ? err.message : fallback);
  }

  function handleScanCode(code: string) {
    setScanLoading(true);
    setFeedback(null);
    try {
      findScanMatch(state, code);
      setScanCode(code);
    } catch (err) {
      setScanCode(null);
      notify('err', err instanceof Error ? err.message : 'Código não localizado.');
    } finally {
      setScanLoading(false);
    }
  }

  async function handleRegisterShift(action: 'entrada' | 'saida') {
    setBusy(true);
    try {
      await registerGuardShiftFs(user, state.activeGuard, action);
      notify(
        'ok',
        action === 'entrada'
          ? 'Entrada registrada na guarita. Bom turno!'
          : 'Saída (fim de turno) registrada. Guarita liberada para o próximo vigia.'
      );
    } catch (err) {
      handleActionError(err, 'Erro ao registrar turno na guarita.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEmployeeToggle(id: string, via: 'qr' | 'manual') {
    const emp = state.employees.find((e) => e.id === id);
    if (!emp) return;
    setBusy(true);
    try {
      await toggleEmployeeGateFs(user, emp, via);
      notify('ok', 'Movimentação de colaborador registrada na auditoria.');
    } catch (err) {
      handleActionError(err, 'Erro ao registrar ponto.');
    } finally {
      setBusy(false);
    }
  }

  function openMachineMovement(m: Machine) {
    const prefilledDriver = m.motoristaAtual || m.responsavel || '';
    const matchesEmployee =
      prefilledDriver === '' || state.employees.some((e) => e.nome === prefilledDriver);
    setCustomDriverMode(!matchesEmployee);
    setMachineModal(m);
    setMoveForm({
      motorista: prefilledDriver,
      destinoObra: m.destinoAtual || m.obraPadrao,
      horimetro: m.horimetro,
    });
  }

  async function handleSubmitMachineMove(e: FormEvent) {
    e.preventDefault();
    if (!machineModal) return;
    setBusy(true);
    try {
      await moveMachineGateFs(user, machineModal, {
        motorista: machineModal.status === 'patio' ? moveForm.motorista : undefined,
        destinoObra: machineModal.status === 'patio' ? moveForm.destinoObra : undefined,
        horimetro: moveForm.horimetro,
      });
      setMachineModal(null);
      notify('ok', 'Movimentação de frota gravada com sucesso.');
    } catch (err) {
      handleActionError(err, 'Erro ao movimentar frota.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitWorkshopArrival(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await registerWorkshopArrivalGateFs(user, state.machines, workshopForm);
      setWorkshopForm({
        patrimonioOuPlaca: '',
        modalidade: 'Embarcada (Carreta Prancha)',
        origem: '',
        transportePlaca: '',
        horimetro: '0',
        defeito: '',
      });
      setWorkshopModalOpen(false);
      notify(
        'ok',
        `Entrada para oficina registrada! O equipamento ${res.codigo} foi bloqueado para saída até liberação da Administração.`
      );
    } catch (err) {
      handleActionError(err, 'Erro ao registrar chegada para oficina.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVisitorStep(id: string) {
    const visitor = state.visitors.find((v) => v.id === id);
    if (!visitor) return;
    setBusy(true);
    try {
      await stepVisitorGateFs(user, visitor);
      notify('ok', 'Registro de terceiro atualizado na guarita.');
    } catch (err) {
      handleActionError(err, 'Erro ao atualizar terceiro.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWalkinSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await createWalkinVisitorGateFs(user, state.visitors, walkinForm);
      setWalkinForm({
        nome: '',
        documento: '',
        empresa: '',
        motivo: '',
        responsavel: '',
        placa: '',
      });
      setShowWalkin(false);
      notify('ok', 'Entrada avulsa de terceiro liberada.');
    } catch (err) {
      handleActionError(err, 'Erro ao registrar terceiro.');
    } finally {
      setBusy(false);
    }
  }

  function openPartReleaseModal(part: PartRelease) {
    setPartModal(part);
    setReleaseForm({ placaTransporte: '', observacaoPortaria: '' });
  }

  async function handleConfirmPartRelease(e: FormEvent) {
    e.preventDefault();
    if (!partModal) return;
    setBusy(true);
    try {
      await releasePartGateFs(user, partModal, releaseForm);
      setPartModal(null);
      notify('ok', 'Conferência confirmada e saída da carga liberada.');
    } catch (err) {
      handleActionError(err, 'Erro ao liberar carga.');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: PorteiroTab; label: string; count?: number; icon: typeof QrCode }> = [
    { id: 'qr_ponto', label: 'QR & Ponto', icon: QrCode },
    { id: 'frota', label: 'Frota', count: summary.maqObra, icon: Truck },
    {
      id: 'terceiros',
      label: 'Terceiros',
      count: summary.visAguardando + summary.visDentro,
      icon: HardHat,
    },
    { id: 'pecas', label: 'Peças / NF', count: summary.pecasPendentes, icon: PackageCheck },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="no-print bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 h-14 sm:h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <Shield className="w-5 h-5 text-blue-400 shrink-0" />
            <span className="font-display font-bold text-sm sm:text-base tracking-tight text-white">
              Guarita Portaria
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300 truncate">
            <span className="truncate">Operador: {user.nome}</span>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium rounded-lg border border-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="no-print flex-1 max-w-5xl w-full mx-auto px-4 py-5 space-y-5">
        {/* Guard Shift Entrada / Saída Strip */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <UserCheck
              className={`w-5 h-5 shrink-0 ${
                isOnShift
                  ? 'text-emerald-600'
                  : state.activeGuard
                  ? 'text-amber-600'
                  : 'text-slate-400'
              }`}
            />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {user.nome}
              </p>
              <p className="text-xs text-slate-600 tabular-nums">
                {isOnShift && state.activeGuard
                  ? `Entrada registrada · Turno ativo na guarita desde ${formatTime(state.activeGuard.turnoInicio)}`
                  : state.activeGuard
                  ? `Guarita ocupada por ${state.activeGuard.nome} (desde ${formatTime(state.activeGuard.turnoInicio)}) — aguarde o fim de turno para entrar`
                  : 'Guarita livre — registre sua entrada para iniciar o turno'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PWAInstallButton variant="subtle" />
            <button
              type="button"
              disabled={busy || state.activeGuard !== null}
              onClick={() => void handleRegisterShift('entrada')}
              title={
                isOnShift
                  ? 'Sua entrada já foi registrada neste turno'
                  : state.activeGuard
                  ? `Aguarde ${state.activeGuard.nome} registrar a saída (fim de turno)`
                  : 'Registrar entrada na guarita'
              }
              className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                state.activeGuard === null
                  ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white cursor-pointer'
                  : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>Entrada</span>
            </button>
            <button
              type="button"
              disabled={busy || !isOnShift}
              onClick={() => void handleRegisterShift('saida')}
              title={
                isOnShift
                  ? 'Registrar saída e liberar a guarita para o próximo porteiro/vigia'
                  : state.activeGuard
                  ? `Somente ${state.activeGuard.nome} pode registrar o fim de turno ativo`
                  : 'Registre sua entrada antes de registrar a saída'
              }
              className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                isOnShift
                  ? 'bg-amber-600 hover:bg-amber-700 border-amber-600 text-white cursor-pointer'
                  : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Saída (Fim de Turno)</span>
            </button>
          </div>
        </section>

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

        {/* Operational Segmented Tab Bar */}
        <nav
          aria-label="Operações da portaria"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[46px] px-3 py-2.5 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
                {typeof t.count === 'number' && t.count > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    ({t.count})
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* TAB 1: QR SCANNER & EMPLOYEE CHECK-IN/OUT */}
        {activeTab === 'qr_ponto' && (
          <div className="space-y-5">
            {summary.pecasPendentes > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-amber-900">
                  <PackageCheck className="w-5 h-5 text-amber-600 shrink-0" />
                  <div className="text-xs sm:text-sm">
                    <strong className="font-semibold">
                      {summary.pecasPendentes}{' '}
                      {summary.pecasPendentes === 1
                        ? 'NF digital aguardando conferência'
                        : 'NFs digitais aguardando conferência'}
                    </strong>{' '}
                    <span className="text-amber-800">
                      — confira com a via impressa do portador antes de liberar a saída.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('pecas')}
                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Conferir NFs Pendentes
                </button>
              </div>
            )}

            <QrScannerPanel onCodeDetected={handleScanCode} loading={scanLoading} />

            <button
              type="button"
              onClick={() => setWorkshopModalOpen(true)}
              className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 px-4 rounded-xl shadow flex items-center justify-center gap-2 text-sm cursor-pointer"
            >
              <Wrench className="w-5 h-5 shrink-0" />
              <span>Registrar Chegada p/ Oficina (Prancha / Reboque / Defeito)</span>
            </button>

            {/* Scanned Entity Action Card */}
            {scanMatch && (
              <section className="bg-white border border-blue-300 rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-blue-700">
                      {scanMatch.kind === 'employee' && 'Colaborador identificado'}
                      {scanMatch.kind === 'machine' && 'Patrimônio / Frota identificado'}
                      {scanMatch.kind === 'visitor' && 'Terceiro / Visitante identificado'}
                      {scanMatch.kind === 'part' && 'Guia de Peças / NF identificada'}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                      {scanMatch.kind === 'part'
                        ? `${scanMatch.item.nf} · ${scanMatch.item.descricao}`
                        : scanMatch.item.nome}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScanCode(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {scanMatch.kind === 'employee' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-200">
                    <div className="flex items-center gap-3.5">
                      {scanMatch.item.foto3x4 ? (
                        <img
                          src={scanMatch.item.foto3x4}
                          alt={scanMatch.item.nome}
                          className="w-14 h-20 object-cover rounded-lg border-2 border-slate-300 shadow-sm shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-20 bg-slate-100 border border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-400 shrink-0">
                          <User className="w-6 h-6" />
                          <span className="text-[9px] uppercase mt-0.5">3x4</span>
                        </div>
                      )}
                      <div className="text-sm text-slate-600 space-y-0.5">
                        <p>
                          {scanMatch.item.cargo} · {scanMatch.item.setor}
                        </p>
                        <p className="text-xs font-mono text-slate-500">
                          {scanMatch.item.qrCode} · Mat. {scanMatch.item.matricula} · CPF{' '}
                          {formatCpf(scanMatch.item.cpf)}
                        </p>
                        <p className="text-xs font-semibold pt-1">
                          Situação atual:{' '}
                          <span
                            className={
                              scanMatch.item.status === 'dentro'
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                            }
                          >
                            {scanMatch.item.status === 'dentro' ? 'No pátio' : 'Fora da unidade'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleEmployeeToggle(scanMatch.item.id, 'qr')}
                      className={`min-h-[48px] px-5 py-2.5 rounded-lg text-sm font-semibold text-white whitespace-nowrap cursor-pointer ${
                        scanMatch.item.status === 'dentro'
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {scanMatch.item.status === 'dentro'
                        ? 'Registrar Saída'
                        : 'Registrar Entrada'}
                    </button>
                  </div>
                )}

                {scanMatch.kind === 'machine' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-200">
                    <div className="text-sm text-slate-600 space-y-0.5">
                      <p className="font-mono text-xs text-slate-500">
                        {scanMatch.item.codigo}
                        {scanMatch.item.placa && scanMatch.item.placa !== 'S/ Placa'
                          ? ` · ${scanMatch.item.placa}`
                          : ''}
                        {' · '}
                        {scanMatch.item.horimetro}
                      </p>
                      <p className="text-xs font-semibold pt-1">
                        Localização:{' '}
                        {scanMatch.item.emManutencao ? (
                          <span className="text-red-700">
                            BLOQUEADO P/ OFICINA · {scanMatch.item.manutencaoModalidade || 'Manutenção'}
                          </span>
                        ) : (
                          <span
                            className={
                              scanMatch.item.status === 'obra'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {scanMatch.item.status === 'obra'
                              ? `Em obra (${scanMatch.item.destinoAtual || scanMatch.item.obraPadrao})`
                              : 'No pátio'}
                          </span>
                        )}
                      </p>
                      {scanMatch.item.emManutencao && scanMatch.item.manutencaoDefeito && (
                        <p className="text-xs text-red-700">
                          Defeito: {scanMatch.item.manutencaoDefeito}
                        </p>
                      )}
                    </div>
                    {scanMatch.item.emManutencao ? (
                      <span className="min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold text-red-800 bg-red-100 border border-red-200 inline-flex items-center gap-1.5 whitespace-nowrap">
                        <Lock className="w-4 h-4" />
                        <span>Bloqueado na Oficina</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openMachineMovement(scanMatch.item)}
                        className="min-h-[48px] px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 whitespace-nowrap cursor-pointer"
                      >
                        {scanMatch.item.status === 'patio'
                          ? 'Registrar Saída p/ Obra'
                          : 'Registrar Retorno ao Pátio'}
                      </button>
                    )}
                  </div>
                )}

                {scanMatch.kind === 'visitor' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-200">
                    <div className="text-sm text-slate-600 space-y-0.5">
                      <p>
                        {scanMatch.item.empresa} · Doc. {scanMatch.item.documento}
                      </p>
                      <p className="text-xs text-slate-500">
                        Motivo: {scanMatch.item.motivo} · Resp.: {scanMatch.item.responsavel}
                      </p>
                    </div>
                    {scanMatch.item.status !== 'saiu' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleVisitorStep(scanMatch.item.id)}
                        className="min-h-[48px] px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 whitespace-nowrap cursor-pointer"
                      >
                        {scanMatch.item.status === 'aguardando'
                          ? 'Liberar Entrada'
                          : 'Registrar Saída'}
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-slate-500">
                        Visita já encerrada
                      </span>
                    )}
                  </div>
                )}

                {scanMatch.kind === 'part' && (
                  <div className="space-y-3 pt-3 border-t border-slate-200">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="text-sm text-slate-600 space-y-0.5">
                        <p>
                          {scanMatch.item.tipoMaterial ? `${scanMatch.item.tipoMaterial} · ` : ''}
                          {scanMatch.item.quantidade} · Destino: {scanMatch.item.destino}
                        </p>
                        {scanMatch.item.responsavelRetirada && (
                          <p className="text-xs font-medium text-slate-700">
                            Portador: {scanMatch.item.responsavelRetirada}
                            {scanMatch.item.documentoResponsavel
                              ? ` (${scanMatch.item.documentoResponsavel})`
                              : ''}
                          </p>
                        )}
                        <p className="text-xs text-slate-500">
                          Autorizado por {scanMatch.item.autorizadoPor}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setNfViewPart(scanMatch.item)}
                          className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <FileText className="w-4 h-4" />
                          <span>Ver NF Digital</span>
                        </button>
                        {scanMatch.item.status === 'pendente' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openPartReleaseModal(scanMatch.item)}
                            className="min-h-[48px] px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                          >
                            Conferir e Liberar Carga
                          </button>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-700">
                            Já liberada às {formatTime(scanMatch.item.liberadoEm)}
                          </span>
                        )}
                      </div>
                    </div>

                    {scanMatch.item.itens && scanMatch.item.itens.length > 0 && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                        <p className="font-semibold text-slate-700">Itens da NF para conferência:</p>
                        <ul className="space-y-1">
                          {scanMatch.item.itens.map((item, idx) => (
                            <li key={idx} className="flex items-center justify-between gap-2 text-slate-700">
                              <span>
                                • [{item.categoria}] {item.descricao}
                                {item.codigo ? ` (${item.codigo})` : ''}
                              </span>
                              <strong className="font-mono whitespace-nowrap">{item.quantidade}</strong>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Quick Employee Gate List */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Controle rápido de colaboradores ({summary.funcDentro} no pátio)
                  </h3>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={empFilter}
                    onChange={(e) => setEmpFilter(e.target.value)}
                    placeholder="Buscar nome ou setor..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {filteredEmployees.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Nenhum colaborador cadastrado no momento.
                  </p>
                ) : (
                  filteredEmployees.map((emp) => (
                    <div
                      key={emp.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="flex items-center gap-3">
                        {emp.foto3x4 ? (
                          <img
                            src={emp.foto3x4}
                            alt={emp.nome}
                            className="w-12 h-16 object-cover rounded-lg border-2 border-slate-300 shadow-sm shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-16 bg-slate-100 border border-slate-200 rounded-lg flex items-center justify-center text-slate-400 text-[10px] font-semibold shrink-0">
                            3x4
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-slate-900">{emp.nome}</span>
                            <span className="font-mono text-xs text-slate-400">{emp.qrCode}</span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {emp.cargo} · {emp.setor}
                            <span className="mx-1.5">·</span>
                            <span
                              className={
                                emp.status === 'dentro'
                                  ? 'font-semibold text-emerald-700'
                                  : 'text-slate-500'
                              }
                            >
                              {emp.status === 'dentro' ? 'No pátio' : 'Fora'}
                            </span>
                            {emp.ultimoRegistroEm && (
                              <span className="tabular-nums">
                                {' '}
                                (às {formatTime(emp.ultimoRegistroEm)})
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleEmployeeToggle(emp.id, 'manual')}
                        className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer ${
                          emp.status === 'dentro'
                            ? 'bg-slate-800 hover:bg-slate-900'
                            : 'bg-blue-600 hover:bg-blue-700'
                        }`}
                      >
                        {emp.status === 'dentro' ? 'Registrar Saída' : 'Registrar Entrada'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: FROTA & MÁQUINAS */}
        {activeTab === 'frota' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setWorkshopModalOpen(true)}
              className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 px-4 rounded-xl shadow flex items-center justify-center gap-2 text-sm cursor-pointer"
            >
              <Wrench className="w-5 h-5 shrink-0" />
              <span>Registrar Chegada p/ Oficina (Prancha / Reboque / Defeito)</span>
            </button>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Movimentação de frota e máquinas
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Registre saída para obra com motorista e destino, ou retorno ao pátio
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={fleetFilter}
                    onChange={(e) => setFleetFilter(e.target.value)}
                    placeholder="Buscar patrimônio ou placa..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {filteredMachines.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Nenhum equipamento ou veículo cadastrado.
                  </p>
                ) : (
                  filteredMachines.map((maq) => (
                    <div
                      key={maq.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        maq.emManutencao ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-700">
                            {maq.codigo}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-sm text-slate-900">{maq.nome}</span>
                          {maq.emManutencao && (
                            <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200 text-[11px] font-bold inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              <span>Oficina / Bloqueado</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {maq.placa && maq.placa !== 'S/ Placa' && (
                            <>
                              <span className="font-mono">{maq.placa}</span> ·{' '}
                            </>
                          )}
                          {maq.marca ? `${maq.marca} · ` : ''}
                          {maq.categoria} ·{' '}
                          {getTipoPatrimonioFromMachine(maq) === 'maquina' ? 'Horímetro' : 'KM'}:{' '}
                          <span className="font-mono tabular-nums">{maq.horimetro}</span>
                        </p>
                        {maq.emManutencao ? (
                          <div className="text-xs text-red-700 space-y-0.5">
                            <p className="font-semibold">
                              {maq.manutencaoModalidade || 'Em manutenção na oficina'}
                              {maq.manutencaoOrigem ? ` · Origem: ${maq.manutencaoOrigem}` : ''}
                              {maq.manutencaoTransporte && maq.manutencaoTransporte !== 'N/A'
                                ? ` · Prancha/Guincho: ${maq.manutencaoTransporte}`
                                : ''}
                            </p>
                            {maq.manutencaoDefeito && (
                              <p className="text-slate-700">Defeito: {maq.manutencaoDefeito}</p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs">
                            {maq.status === 'obra' ? (
                              <span className="font-semibold text-amber-700">
                                Em obra: {maq.destinoAtual || maq.obraPadrao} · Condutor:{' '}
                                {maq.motoristaAtual || maq.responsavel || '—'}
                              </span>
                            ) : (
                              <span className="font-semibold text-emerald-700">
                                Disponível no pátio
                                {maq.responsavel ? ` · Resp.: ${maq.responsavel}` : ''}
                              </span>
                            )}
                          </p>
                        )}
                      </div>

                      {maq.emManutencao ? (
                        <button
                          type="button"
                          disabled
                          title="Saída bloqueada até liberação da Administração"
                          className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold text-red-700 bg-red-100 border border-red-200 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-not-allowed"
                        >
                          <Lock className="w-4 h-4" />
                          <span>Bloqueado (Oficina)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openMachineMovement(maq)}
                          className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold text-white flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                            maq.status === 'patio'
                              ? 'bg-blue-600 hover:bg-blue-700'
                              : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                        >
                          <ArrowLeftRight className="w-4 h-4" />
                          <span>
                            {maq.status === 'patio'
                              ? 'Registrar Saída p/ Obra'
                              : 'Registrar Retorno ao Pátio'}
                          </span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: TERCEIROS & VISITANTES */}
        {activeTab === 'terceiros' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Terceiros e visitantes autorizados
                </h2>
                <p className="text-xs text-slate-500">
                  Libere pré-cadastros do RH ou registre entrada avulsa na guarita
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWalkin((v) => !v)}
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{showWalkin ? 'Fechar Formulário' : 'Entrada Avulsa'}</span>
              </button>
            </div>

            {showWalkin && (
              <form
                onSubmit={handleWalkinSubmit}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
              >
                <input
                  type="text"
                  required
                  placeholder="Nome completo"
                  value={walkinForm.nome}
                  onChange={(e) => setWalkinForm({ ...walkinForm, nome: e.target.value })}
                  className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="text"
                  required
                  placeholder="CPF ou RG"
                  value={walkinForm.documento}
                  onChange={(e) => setWalkinForm({ ...walkinForm, documento: e.target.value })}
                  className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="text"
                  required
                  placeholder="Empresa"
                  value={walkinForm.empresa}
                  onChange={(e) => setWalkinForm({ ...walkinForm, empresa: e.target.value })}
                  className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="text"
                  required
                  placeholder="Motivo / Setor"
                  value={walkinForm.motivo}
                  onChange={(e) => setWalkinForm({ ...walkinForm, motivo: e.target.value })}
                  className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="text"
                  placeholder="Quem autorizou / Responsável"
                  value={walkinForm.responsavel}
                  onChange={(e) => setWalkinForm({ ...walkinForm, responsavel: e.target.value })}
                  className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Placa (opcional)"
                    value={walkinForm.placa}
                    onChange={(e) => setWalkinForm({ ...walkinForm, placa: e.target.value })}
                    className="flex-1 min-w-0 px-3 py-2.5 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Liberar
                  </button>
                </div>
              </form>
            )}

            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
              {state.visitors.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500">
                  Nenhum visitante ou terceiro registrado.
                </p>
              ) : (
                state.visitors.map((v) => (
                  <div
                    key={v.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">{v.nome}</span>
                        <span className="font-mono text-xs text-slate-400">{v.qrCode}</span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {v.empresa} · Doc. <span className="font-mono">{v.documento}</span>
                        {v.placa ? ` · Placa ${v.placa}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        {v.motivo} · Resp.: {v.responsavel}
                      </p>
                      <p className="text-xs">
                        {v.status === 'aguardando' && (
                          <span className="font-semibold text-amber-700">
                            Pré-cadastrado · Aguardando chegada
                          </span>
                        )}
                        {v.status === 'dentro' && (
                          <span className="font-semibold text-emerald-700 tabular-nums">
                            No pátio desde {formatTime(v.entradaEm)}
                          </span>
                        )}
                        {v.status === 'saiu' && (
                          <span className="text-slate-500 tabular-nums">
                            Saída registrada às {formatTime(v.saidaEm)}
                          </span>
                        )}
                      </p>
                    </div>

                    {v.status !== 'saiu' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleVisitorStep(v.id)}
                        className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer ${
                          v.status === 'aguardando'
                            ? 'bg-blue-600 hover:bg-blue-700'
                            : 'bg-slate-800 hover:bg-slate-900'
                        }`}
                      >
                        {v.status === 'aguardando' ? 'Liberar Entrada' : 'Registrar Saída'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {/* TAB 4: CONFERÊNCIA PEÇAS / NF */}
        {activeTab === 'pecas' && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Conferência digital e física de NFs (Peças e Acessórios)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Compare a NF digital recebida com a via impressa apresentada pelo responsável antes de liberar a saída
              </p>
            </div>

            <div className="divide-y divide-slate-200">
              {state.parts.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500">
                  Nenhuma NF ou guia de peças emitida.
                </p>
              ) : (
                state.parts.map((part) => (
                  <div
                    key={part.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                          {part.nf}
                        </span>
                        <span className="font-mono text-xs text-slate-500">{part.qrCode}</span>
                        {part.tipoMaterial && (
                          <span className="text-xs font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                            {part.tipoMaterial}
                          </span>
                        )}
                      </div>
                      <p className="font-semibold text-sm text-slate-900">{part.descricao}</p>
                      <p className="text-xs text-slate-600">
                        Resumo: <strong>{part.quantidade}</strong> · Destino: <strong>{part.destino}</strong>
                        {part.responsavelRetirada
                          ? ` · Portador: ${part.responsavelRetirada}${
                              part.documentoResponsavel ? ` (${part.documentoResponsavel})` : ''
                            }`
                          : ''}
                      </p>
                      {part.itens && part.itens.length > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs space-y-1">
                          {part.itens.map((item, idx) => (
                            <div
                              key={`${item.descricao}-${idx}`}
                              className="flex items-center justify-between gap-2 text-slate-700"
                            >
                              <span>
                                {idx + 1}. [{item.categoria}] {item.descricao}
                                {item.codigo ? ` · Cód. ${item.codigo}` : ''}
                              </span>
                              <strong className="font-mono whitespace-nowrap">
                                {item.quantidade}
                              </strong>
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-slate-500">
                        Autorizado por {part.autorizadoPor}
                        {part.observacao ? ` · Obs.: ${part.observacao}` : ''}
                      </p>
                      {part.status === 'liberado' ? (
                        <p className="text-xs font-semibold text-emerald-700 tabular-nums flex items-center gap-1.5 pt-0.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            Liberado às {formatDateTime(part.liberadoEm)} por {part.conferidoPor}
                            {part.placaTransporte ? ` · Placa ${part.placaTransporte}` : ''}
                          </span>
                        </p>
                      ) : (
                        <p className="text-xs font-semibold text-amber-700 pt-0.5">
                          Recebida digitalmente · Aguardando conferência física na portaria
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setNfViewPart(part)}
                        className="min-h-[42px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                        <span>Ver NF Digital</span>
                      </button>
                      {part.status === 'pendente' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openPartReleaseModal(part)}
                          className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Conferir e Liberar
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}
      </main>

      {/* Machine Departure / Return Modal */}
      {machineModal && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitMachineMove}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {machineModal.status === 'patio' ? 'Saída de Frota' : 'Retorno ao Pátio'}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  {machineModal.codigo} · {machineModal.nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMachineModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {machineModal.status === 'patio' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Motorista / Operador responsável
                  </label>
                  <select
                    required={!customDriverMode}
                    value={customDriverMode ? '__custom__' : moveForm.motorista}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setCustomDriverMode(true);
                        setMoveForm({ ...moveForm, motorista: '' });
                      } else {
                        setCustomDriverMode(false);
                        setMoveForm({ ...moveForm, motorista: val });
                      }
                    }}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Selecione o funcionário responsável...</option>
                    {[...state.employees]
                      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                      .map((emp) => (
                        <option key={emp.id} value={emp.nome}>
                          {emp.nome} · {emp.cargo}
                        </option>
                      ))}
                    <option value="__custom__">Outro condutor (digitar nome)</option>
                  </select>
                  {customDriverMode && (
                    <input
                      type="text"
                      required
                      value={moveForm.motorista}
                      onChange={(e) => setMoveForm({ ...moveForm, motorista: e.target.value })}
                      placeholder="Digite o nome do condutor"
                      className="mt-2 w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Obra / Destino
                  </label>
                  <input
                    type="text"
                    required
                    value={moveForm.destinoObra}
                    onChange={(e) => setMoveForm({ ...moveForm, destinoObra: e.target.value })}
                    placeholder="Ex: Obra Rodovia Norte km 42"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {getTipoPatrimonioFromMachine(machineModal) === 'maquina'
                  ? 'Horímetro atual (horas)'
                  : 'Quilometragem atual (KM)'}
              </label>
              <input
                type="text"
                value={moveForm.horimetro}
                onChange={(e) => setMoveForm({ ...moveForm, horimetro: e.target.value })}
                placeholder={
                  getTipoPatrimonioFromMachine(machineModal) === 'maquina'
                    ? 'Ex: 4.835 h'
                    : 'Ex: 142.450 km'
                }
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[44px] py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {machineModal.status === 'patio' ? 'Confirmar Saída' : 'Confirmar Retorno'}
              </button>
              <button
                type="button"
                onClick={() => setMachineModal(null)}
                className="min-h-[44px] py-2.5 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Part / NF Release Modal */}
      {partModal && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmPartRelease}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-500">Conferência na Guarita</p>
                <h3 className="text-base font-bold text-slate-900">
                  {partModal.nf} · {partModal.descricao}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {partModal.quantidade} · Destino: {partModal.destino}
                </p>
                {partModal.responsavelRetirada && (
                  <p className="text-xs font-medium text-slate-700 mt-0.5">
                    Portador: {partModal.responsavelRetirada}
                    {partModal.documentoResponsavel
                      ? ` (${partModal.documentoResponsavel})`
                      : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPartModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {partModal.itens && partModal.itens.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1.5">
                <p className="font-semibold text-slate-700">
                  Conferência física dos itens ({partModal.itens.length}):
                </p>
                <div className="divide-y divide-slate-200">
                  {partModal.itens.map((item, idx) => (
                    <div
                      key={`${item.descricao}-${idx}`}
                      className="py-1.5 flex items-center justify-between gap-2 text-slate-700"
                    >
                      <span>
                        {idx + 1}. [{item.categoria}] {item.descricao}
                        {item.codigo ? ` (${item.codigo})` : ''}
                      </span>
                      <strong className="font-mono whitespace-nowrap">{item.quantidade}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Placa do veículo de transporte (opcional)
              </label>
              <input
                type="text"
                value={releaseForm.placaTransporte}
                onChange={(e) =>
                  setReleaseForm({ ...releaseForm, placaTransporte: e.target.value })
                }
                placeholder="Ex: ABC-1D23"
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Observação da conferência física
              </label>
              <input
                type="text"
                value={releaseForm.observacaoPortaria}
                onChange={(e) =>
                  setReleaseForm({ ...releaseForm, observacaoPortaria: e.target.value })
                }
                placeholder="Ex: Volumes e peças conferidos com a NF impressa"
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[44px] py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Liberar Saída
              </button>
              <button
                type="button"
                onClick={() => setPartModal(null)}
                className="min-h-[44px] py-2.5 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Workshop Arrival Modal (Prancha / Reboque / Defeito) */}
      {workshopModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Wrench className="w-5 h-5 text-amber-600 shrink-0" />
                <span>Entrada para Oficina / Manutenção</span>
              </h3>
              <button
                type="button"
                onClick={() => setWorkshopModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitWorkshopArrival} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nº de Patrimônio / Placa:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: PAT-002 ou Placa"
                  value={workshopForm.patrimonioOuPlaca}
                  onChange={(e) =>
                    setWorkshopForm({
                      ...workshopForm,
                      patrimonioOuPlaca: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Como chegou na portaria?
                </label>
                <select
                  required
                  value={workshopForm.modalidade}
                  onChange={(e) =>
                    setWorkshopForm({ ...workshopForm, modalidade: e.target.value })
                  }
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="Embarcada (Carreta Prancha)">
                    Embarcada (Carreta Prancha)
                  </option>
                  <option value="Rebocada (Guincho / Cambão)">
                    Rebocada (Guincho / Cambão)
                  </option>
                  <option value="Rodando com Defeito">
                    Rodando por meios próprios (com defeito)
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Obra / Pátio de Origem:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Obra BR-153 / Pátio Sul"
                    value={workshopForm.origem}
                    onChange={(e) => setWorkshopForm({ ...workshopForm, origem: e.target.value })}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Placa Prancha / Guincho:
                  </label>
                  <input
                    type="text"
                    placeholder="Opcional (Ex: XYZ-9988)"
                    value={workshopForm.transportePlaca}
                    onChange={(e) =>
                      setWorkshopForm({
                        ...workshopForm,
                        transportePlaca: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Horímetro / KM (Deixe 0 se painel apagado):
                </label>
                <input
                  type="text"
                  required
                  value={workshopForm.horimetro}
                  onChange={(e) =>
                    setWorkshopForm({ ...workshopForm, horimetro: e.target.value })
                  }
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Defeito Relatado / Observação Visual:
                </label>
                <textarea
                  rows={2}
                  required
                  placeholder="Ex: Vazamento hidráulico, motor falhando, pneu estourado..."
                  value={workshopForm.defeito}
                  onChange={(e) => setWorkshopForm({ ...workshopForm, defeito: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold py-3 rounded-xl shadow text-sm cursor-pointer"
              >
                {busy
                  ? 'Registrando...'
                  : 'Confirmar Entrada e Bloquear p/ Oficina'}
              </button>
            </form>
          </div>
        </div>
      )}

      <NfDocumentModal
        part={nfViewPart}
        branding={state.companyBranding}
        onClose={() => setNfViewPart(null)}
        onReleaseAtGate={(part) => {
          setNfViewPart(null);
          openPartReleaseModal(part);
        }}
      />
    </div>
  );
}
