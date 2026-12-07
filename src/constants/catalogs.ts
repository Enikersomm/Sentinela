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

export type PatrimonioTipo = 'maquina' | 'frota';

export const TIPOS_FROTA: Record<string, string[]> = {
  'Linha Amarela / Maquinário Pesado': [
    'Pá Carregadeira',
    'Retroescavadeira',
    'Escavadeira Hidráulica',
    'Motoniveladora (Patrol)',
    'Trator de Esteira',
    'Rolo Compactador',
    'Mini Carregadeira (Bobcat)',
    'Mini Escavadeira',
    'Trator Agrícola / Pneus',
    'Perfuratriz / Bate-Estacas',
    'Vibroacabadora',
    'Fresadora de Asfalto',
  ],
  'Movimentação de Carga e Elevação': [
    'Empilhadeira',
    'Guindaste',
    'Caminhão Munck (Guindauto)',
    'Manipulador Telescópico',
    'Plataforma Elevatória',
  ],
  'Caminhões e Pesados': [
    'Caminhão Basculante (Caçamba)',
    'Caminhão Tanque / Pipa',
    'Caminhão Comboio (Lubrificação)',
    'Caminhão Baú',
    'Caminhão Carroceria / Grade Baixa',
    'Caminhão Betoneira',
    'Caminhão Prancha (Cegonha/Transporte)',
    'Cavalo Mecânico (Truck / Traçado)',
  ],
  'Carretas e Implementos': [
    'Carreta Prancha (Carrega Tudo)',
    'Carreta Basculante',
    'Carreta Tanque',
    'Carreta Graneleira / Carga Seca',
    'Semi-Reboque',
    'Reboque / Carretinha',
  ],
  'Veículos Leves e Utilitários': [
    'Picape Leve (Ex: Saveiro / Strada)',
    'Picape Média 4x4 (Ex: Hilux / S10 / Ranger)',
    'Carro de Passeio / Administrativo',
    'Utilitário / Furgão (Ex: Fiorino / Kangoo)',
    'Van / Micro-ônibus',
    'Ônibus',
    'Motocicleta',
  ],
  'Equipamentos Estacionários / Apoio': [
    'Gerador de Energia',
    'Compressor de Ar',
    'Torre de Iluminação',
    "Bomba d'Água / Motobomba",
  ],
};

export function getTipoPatrimonioByCategoria(categoria: string): PatrimonioTipo {
  const fleetGroups = [
    'Caminhões, Ônibus e Implementos',
    'Carros, Picapes e Utilitários',
    'Frota / Veículo',
    'Caminhões e Pesados',
    'Carretas e Implementos',
    'Veículos Leves e Utilitários',
  ];
  if (fleetGroups.includes(categoria)) {
    return 'frota';
  }
  const fleetItems = [
    ...(TIPOS_FROTA['Caminhões e Pesados'] || []),
    ...(TIPOS_FROTA['Carretas e Implementos'] || []),
    ...(TIPOS_FROTA['Veículos Leves e Utilitários'] || []),
    'Caminhão Munck (Guindauto)',
  ];
  if (fleetItems.includes(categoria)) {
    return 'frota';
  }
  if (
    /^(caminh[aã]o|carreta|semi-reboque|reboque|picape|carro|utilit[aá]rio|van\b|[oô]nibus|motocicleta|cavalo mec[aâ]nico)/i.test(
      categoria.trim()
    )
  ) {
    return 'frota';
  }
  return 'maquina';
}

export function getTipoPatrimonioFromMachine(machine: {
  categoria: string;
  placa?: string;
  horimetro?: string;
}): PatrimonioTipo {
  const placa = (machine.placa || '').trim();
  const reading = (machine.horimetro || '').trim();
  if (placa && placa !== 'S/ Placa' && !/^s[eé]rie\b/i.test(placa)) {
    return 'frota';
  }
  if (/\bkm\b/i.test(reading)) {
    return 'frota';
  }
  if (/\bh\b/i.test(reading)) {
    return 'maquina';
  }
  return getTipoPatrimonioByCategoria(machine.categoria);
}

