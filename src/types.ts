export type UserRole = 'admin' | 'porteiro';

export interface AuthUser {
  id: string;
  nome: string;
  email: string;
  cpf: string;
  role: UserRole;
}

export interface OperatorRecord {
  id: string;
  uid: string;
  nome: string;
  email: string;
  cpf: string;
  role: UserRole;
  ativo: boolean;
  criadoEm: string;
}

export interface OperatorInvite {
  id: string;
  nome: string;
  email: string;
  cpf: string;
  role: UserRole;
  ativo: boolean;
  criadoEm: string;
}

export interface ActiveGuardInfo {
  operatorId: string;
  nome: string;
  cpf: string;
  turnoInicio: string;
}

export interface CompanyBranding {
  nome: string;
  logoBase64: string;
}

export interface Employee {
  id: string;
  qrCode: string;
  nome: string;
  cpf: string;
  matricula: string;
  telefone?: string;
  foto3x4?: string;
  cargo: string;
  setor: string;
  turno: string;
  status: 'dentro' | 'fora';
  ultimoRegistroEm: string | null;
}

export interface Machine {
  id: string;
  qrCode: string;
  codigo: string;
  nome: string;
  placa: string;
  categoria: string;
  marca?: string;
  responsavel?: string;
  obraPadrao: string;
  horimetro: string;
  status: 'patio' | 'obra';
  motoristaAtual: string | null;
  destinoAtual: string | null;
  ultimoMovimentoEm: string | null;
  emManutencao?: boolean;
  manutencaoModalidade?: string;
  manutencaoOrigem?: string;
  manutencaoTransporte?: string;
  manutencaoDefeito?: string;
  manutencaoEm?: string | null;
}

export interface PartReleaseItem {
  categoria: string;
  codigo?: string;
  descricao: string;
  quantidade: string;
}

export interface PartRelease {
  id: string;
  qrCode: string;
  nf: string;
  descricao: string;
  quantidade: string;
  destino: string;
  autorizadoPor: string;
  observacao: string;
  tipoMaterial?: string;
  responsavelRetirada?: string;
  documentoResponsavel?: string;
  itens?: PartReleaseItem[];
  status: 'pendente' | 'liberado';
  criadoEm: string;
  liberadoEm: string | null;
  conferidoPor: string | null;
  placaTransporte: string | null;
  observacaoPortaria: string | null;
}

export interface Visitor {
  id: string;
  qrCode: string;
  nome: string;
  documento: string;
  empresa: string;
  motivo: string;
  responsavel: string;
  placa: string;
  dataPrevista: string;
  status: 'aguardando' | 'dentro' | 'saiu';
  entradaEm: string | null;
  saidaEm: string | null;
}

export type AuditCategory = 'funcionario' | 'frota' | 'terceiro' | 'peca' | 'guarita';

export interface AuditLog {
  id: string;
  timestamp: string;
  categoria: AuditCategory;
  acao: string;
  alvo: string;
  detalhes: string;
  operadorNome: string;
  operadorRole: UserRole;
}

export interface AppStatePayload {
  activeGuard: ActiveGuardInfo | null;
  companyBranding: CompanyBranding;
  employees: Employee[];
  machines: Machine[];
  parts: PartRelease[];
  visitors: Visitor[];
  operators: OperatorRecord[];
  invites: OperatorInvite[];
  auditLogs: AuditLog[];
  seeded: boolean;
  serverTime: string;
}

export type ScanMatch =
  | { kind: 'employee'; item: Employee }
  | { kind: 'machine'; item: Machine }
  | { kind: 'visitor'; item: Visitor }
  | { kind: 'part'; item: PartRelease };
