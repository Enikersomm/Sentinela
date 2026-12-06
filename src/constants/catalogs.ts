export const MARCAS_FROTA: Record<string, string[]> = {
  'Maquinário Pesado / Linha Amarela': [
    'Caterpillar (CAT)',
    'Komatsu',
    'Volvo',
    'JCB',
    'John Deere',
    'Case',
    'New Holland',
    'Hyundai Heavy',
    'Liebherr',
    'Doosan / Develon',
    'Bobcat',
    'XCMG',
    'Sany',
    'LiuGong',
    'SDLG',
    'Zoomlion',
    'Wacker Neuson',
    'Yanmar',
    'Kubota',
    'Terex',
    'Manitou',
    'Massey Ferguson',
    'Valtra',
    'Agrale',
    'Agritech',
    'Mahindra',
    'LS Tractor',
  ],
  'Caminhões, Ônibus e Implementos': [
    'Mercedes-Benz',
    'Volkswagen Caminhões',
    'Volvo Trucks',
    'Scania',
    'Iveco',
    'DAF',
    'MAN',
    'Ford Caminhões',
    'Agrale',
    'Sinotruk',
    'Foton',
    'JAC Motors',
    'Randon (Implementos)',
    'Librelato',
    'Facchini',
    'Guerra',
  ],
  'Carros, Picapes e Utilitários': [
    'Fiat',
    'Volkswagen',
    'Chevrolet',
    'Toyota',
    'Ford',
    'Hilux / Toyota',
    'Mitsubishi',
    'Nissan',
    'Renault',
    'Hyundai',
    'Jeep',
    'RAM',
    'Peugeot',
    'Citroën',
    'Honda',
    'BYD',
    'GWM',
    'Chery (Caoa Chery)',
    'Kia',
    'Iveco Daily',
  ],
  'Empilhadeiras, Geradores e Outros': [
    'Hyster',
    'Yale',
    'Still',
    'Toyota Empilhadeiras',
    'Linde',
    'Hangcha',
    'Heli',
    'Crown',
    'Stemac (Geradores)',
    'Cummins',
    'Atlas Copco (Compressores)',
    'Outra Marca',
  ],
};

export const LISTA_PROFISSOES: Record<string, string[]> = {
  'Operação de Máquinas e Frota': [
    'Operador de Retroescavadeira',
    'Operador de Escavadeira Hidráulica',
    'Operador de Pá Carregadeira',
    'Operador de Motoniveladora (Patrol)',
    'Operador de Trator de Esteira',
    'Operador de Empilhadeira',
    'Operador de Guindaste',
    'Operador de Trator de Pneu',
    'Operador de Munck',
    'Operador de Rolo Compactador',
    'Motorista de Caminhão Basculante',
    'Motorista de Caminhão Comboio / Pipa / Caçamba',
    'Motorista de Carreta / Prancha',
    'Motorista de Veículo Leve',
  ],
  'Manutenção e Oficina': [
    'Mecânico de Máquinas Pesadas',
    'Mecânico Diesel',
    'Mecânico de Manutenção Industrial',
    'Eletricista Automotivo / Linha Pesada',
    'Soldador / Caldeireiro',
    'Torneiro Mecânico',
    'Borracheiro',
    'Lubrificador',
    'Auxiliar de Oficina',
  ],
  'Pátio, Logística e Segurança': [
    'Porteiro / Vigia',
    'Controlador de Acesso',
    'Almoxarife',
    'Conferente de Carga e Descarga',
    'Auxiliar de Pátio / Serviços Gerais',
    'Técnico em Segurança do Trabalho',
    'Engenheiro de Segurança do Trabalho',
    'Encarregado de Pátio / Frota',
  ],
  'Administração e Gestão': [
    'Auxiliar Administrativo',
    'Assistente de RH',
    'Analista de Recursos Humanos',
    'Coordenador de Frota / Logística',
    'Comprador / Suprimentos',
    'Analista Financeiro',
    'Engenheiro Mecânico / Civil',
    'Gerente Operacional',
    'Diretor',
  ],
};

export function getSystemRoleForCargo(cargo: string): 'porteiro' | 'admin' | null {
  const trimmed = cargo.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  if (
    trimmed === 'Porteiro / Vigia' ||
    trimmed === 'Controlador de Acesso' ||
    lower.includes('porteiro') ||
    lower.includes('vigia') ||
    lower.includes('guarita') ||
    lower.includes('controlador de acesso')
  ) {
    return 'porteiro';
  }

  const adminCargos = LISTA_PROFISSOES['Administração e Gestão'] || [];
  if (
    adminCargos.includes(trimmed) ||
    lower.includes('administrativ') ||
    lower.includes('recursos humanos') ||
    /\brh\b/.test(lower) ||
    lower.includes('gerente') ||
    lower.includes('diretor') ||
    lower.includes('coordenador') ||
    lower.includes('financeiro') ||
    lower.includes('comprador')
  ) {
    return 'admin';
  }

  return null;
}

