/**
 * The string layer — §6.4, §14 (P18.03 AC-4).
 *
 * Every user-visible string lives here under a locale key. A literal in a
 * component fails the string-source lint, which is what keeps a second locale
 * cheap: adding one is a data change, not a sweep through JSX.
 *
 * pt-BR is authored (`ASM-P18-03`). `en` exists from day one so the layer is
 * genuinely multi-locale rather than nominally so — a single-locale "i18n
 * layer" always turns out to have hard-coded assumptions.
 */

export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'pt-BR';

/**
 * Keys are dotted and namespaced by surface, so an unused string is findable
 * and a missing one is obvious.
 */
export const STRINGS = {
  'pt-BR': {
    'common.loading': 'Carregando…',
    'common.empty': 'Nada por aqui ainda',
    'common.error': 'Algo deu errado',
    'common.retry': 'Tentar novamente',
    'common.denied': 'Você não tem acesso a este conteúdo',
    'common.cancel': 'Cancelar',
    'common.confirm': 'Confirmar',
    'common.save': 'Salvar',
    'common.close': 'Fechar',
    'common.required': 'Obrigatório',
    'common.optional': 'Opcional',
    'table.empty': 'Nenhum resultado',
    'table.loadMore': 'Carregar mais',
    'table.previous': 'Anterior',
    'table.next': 'Próxima',
    'form.invalid': 'Verifique os campos destacados',
    'form.typeToConfirm': 'para confirmar',
    'time.now': 'agora',
    'time.minutesAgo': 'há {count} min',
    'time.hoursAgo': 'há {count} h',
    'time.daysAgo': 'há {count} d',
    'chart.collectedPrefix': 'Coletado {relative}',
    'chart.viewAsTable': 'Ver como tabela',
    'chart.gap': 'Sem coleta',
    'chart.indicative': 'Indicativo',
    'chart.indicativeExplanation':
      'Definições de métrica variam entre plataformas; use como referência, não como comparação exata.',
    'chart.absentTitle': 'Coleta ainda não realizada',
    'chart.absentBody': 'Próxima janela agendada: {nextWindow}',
    'chart.target': 'Meta',
    'chart.tableColumnSeries': 'Série',
    'chart.tableColumnPeriod': 'Período',
    'chart.legend': 'Legenda',
    'grid.selectAllLoaded': 'Selecionar as {count} linhas carregadas',
    'grid.selectRow': 'Selecionar linha',
    'grid.selectedCount': '{count} selecionadas',
    'grid.bulkActions': 'Ações em lote',
    'grid.columns': 'Colunas',
    'grid.pin': 'Fixar',
    'grid.unpin': 'Desafixar',
    'grid.pinLimitReached': 'Limite de 3 colunas fixadas atingido',
    'grid.moveUp': 'Mover para cima',
    'grid.moveDown': 'Mover para baixo',
    'grid.density': 'Densidade',
    'grid.densityComfortable': 'Padrão',
    'grid.densityCompact': 'Compacta',
    'grid.clearFilters': 'Limpar filtros',
    'grid.removeFilter': 'Remover filtro {label}',
    'grid.rowPosition': 'Linha {index} de {count}',
    'grid.notDraggableReason': 'Este item não pode ser movido: {reason}',
    'grid.sortAscending': 'Ordenar crescente',
    'grid.sortDescending': 'Ordenar decrescente',
    'media.play': 'Reproduzir',
    'media.pause': 'Pausar',
    'media.mute': 'Silenciar',
    'media.unmute': 'Reativar som',
    'media.fullscreen': 'Tela cheia',
    'media.captions': 'Legendas',
    'media.volume': 'Volume',
    'media.playbackRate': 'Velocidade',
    'media.shortcuts': 'Atalhos de teclado',
    'media.aiDisclosure': 'Conteúdo gerado por IA',
    'media.refusedUrl': 'Este vídeo não pôde ser carregado com segurança',
    'media.refusedUrlNextAction': 'Solicite um novo link ao suporte',
    'media.refreshFailed': 'Não foi possível renovar o acesso ao vídeo',
    'media.time': '{elapsed} / {total}',
    'media.posterFallback': 'Prévia indisponível',
    'media.comparisonLabel': 'Comparação lado a lado',
    'media.annotationAdd': 'Adicionar marcação',
    'media.annotationAt': 'Marcação em {time}',
    'media.captionsUnavailable': 'Sem legendas disponíveis',
    'waveform.play': 'Reproduzir áudio',
    'waveform.pause': 'Pausar áudio',
    'upload.dropOrBrowse': 'Selecionar arquivo',
    'upload.cancel': 'Cancelar envio',
    'upload.rejected': '{name}: {reason}',
    'upload.rejectedTypeReason': 'Tipo de arquivo não permitido',
    'upload.rejectedSizeReason': 'Arquivo excede o tamanho máximo de {max}',
    'upload.progress': '{percent}% enviado',
    'editor.savedPrefix': 'Salvo {relative}',
    'editor.saving': 'Salvando…',
    'editor.saveFailed': 'Falha ao salvar. O texto foi mantido nesta tela.',
    'editor.retry': 'Tentar salvar novamente',
    'editor.insertNode': 'Inserir {node}',
    'editor.slashMenu': 'Menu de inserção',
    'editor.readOnly': 'Somente leitura',
    'editor.wordCount': '{count} palavras faladas',
    'editor.hookLabel': 'Gancho',
    'editor.sectionLabel': 'Seção',
    'editor.directionLabel': 'Direção de cena',
    'editor.brollLabel': 'Instrução visual',
    'editor.ctaLabel': 'Chamada para ação',
    'editor.paragraphLabel': 'Parágrafo',
    'editor.canvasLabel': 'Editor de roteiro',
    'drag.lifted': '{item} selecionado. Use as setas para mover, espaço para soltar, esc para cancelar.',
    'drag.movedTo': '{target}, alvo válido',
    'drag.noValidTargets': 'Nenhum alvo válido disponível',
    'drag.dropped': '{item} movido para {target}',
    'drag.cancelled': 'Movimento cancelado',
    'drag.notDraggable': 'Não é possível mover: {reason}',
    'drag.rejected': 'O servidor recusou esta movimentação. O item voltou à posição original.',
    'drag.instructions': 'Espaço para selecionar, setas para mover, espaço para soltar, esc para cancelar',
    'calendar.month': 'Mês',
    'calendar.week': 'Semana',
    'calendar.agenda': 'Agenda',
    'calendar.moreItems': '+{count}',
    'calendar.today': 'Hoje',
    'calendar.createAt': 'Criar em {date}',
    'calendar.timezoneLabel': 'Fuso horário: {zone}',
    'calendar.emptyDay': 'Nenhum item agendado',
    'calendar.gridLabel': 'Calendário editorial',
    'shell.skipToContent': 'Pular para o conteúdo',
    'shell.topbar': 'Barra superior',
    'shell.navigation': 'Navegação principal',
    'shell.metaRail': 'Painel auxiliar',
    'shell.collapseRail': 'Recolher navegação',
    'shell.expandRail': 'Expandir navegação',
    'shell.drawerRegion': 'Painel de detalhe',
    'shell.routeAnnounce': 'Navegou para {title}',
  },
  en: {
    'common.loading': 'Loading…',
    'common.empty': 'Nothing here yet',
    'common.error': 'Something went wrong',
    'common.retry': 'Try again',
    'common.denied': 'You do not have access to this content',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.save': 'Save',
    'common.close': 'Close',
    'common.required': 'Required',
    'common.optional': 'Optional',
    'table.empty': 'No results',
    'table.loadMore': 'Load more',
    'table.previous': 'Previous',
    'table.next': 'Next',
    'form.invalid': 'Check the highlighted fields',
    'form.typeToConfirm': 'to confirm',
    'time.now': 'now',
    'time.minutesAgo': '{count} min ago',
    'time.hoursAgo': '{count} h ago',
    'time.daysAgo': '{count} d ago',
    'chart.collectedPrefix': 'Collected {relative}',
    'chart.viewAsTable': 'View as table',
    'chart.gap': 'No collection',
    'chart.indicative': 'Indicative',
    'chart.indicativeExplanation':
      'Metric definitions differ across platforms; treat this as a reference, not an exact comparison.',
    'chart.absentTitle': 'Collection has not run yet',
    'chart.absentBody': 'Next scheduled window: {nextWindow}',
    'chart.target': 'Target',
    'chart.tableColumnSeries': 'Series',
    'chart.tableColumnPeriod': 'Period',
    'chart.legend': 'Legend',
    'grid.selectAllLoaded': 'Select the {count} loaded rows',
    'grid.selectRow': 'Select row',
    'grid.selectedCount': '{count} selected',
    'grid.bulkActions': 'Bulk actions',
    'grid.columns': 'Columns',
    'grid.pin': 'Pin',
    'grid.unpin': 'Unpin',
    'grid.pinLimitReached': 'Limit of 3 pinned columns reached',
    'grid.moveUp': 'Move up',
    'grid.moveDown': 'Move down',
    'grid.density': 'Density',
    'grid.densityComfortable': 'Comfortable',
    'grid.densityCompact': 'Compact',
    'grid.clearFilters': 'Clear filters',
    'grid.removeFilter': 'Remove filter {label}',
    'grid.rowPosition': 'Row {index} of {count}',
    'grid.notDraggableReason': 'This item cannot be moved: {reason}',
    'grid.sortAscending': 'Sort ascending',
    'grid.sortDescending': 'Sort descending',
    'media.play': 'Play',
    'media.pause': 'Pause',
    'media.mute': 'Mute',
    'media.unmute': 'Unmute',
    'media.fullscreen': 'Fullscreen',
    'media.captions': 'Captions',
    'media.volume': 'Volume',
    'media.playbackRate': 'Playback speed',
    'media.shortcuts': 'Keyboard shortcuts',
    'media.aiDisclosure': 'AI-generated content',
    'media.refusedUrl': 'This video could not be loaded securely',
    'media.refusedUrlNextAction': 'Request a new link from support',
    'media.refreshFailed': 'Could not renew access to this video',
    'media.time': '{elapsed} / {total}',
    'media.posterFallback': 'Preview unavailable',
    'media.comparisonLabel': 'Side-by-side comparison',
    'media.annotationAdd': 'Add annotation',
    'media.annotationAt': 'Annotation at {time}',
    'media.captionsUnavailable': 'No captions available',
    'waveform.play': 'Play audio',
    'waveform.pause': 'Pause audio',
    'upload.dropOrBrowse': 'Choose file',
    'upload.cancel': 'Cancel upload',
    'upload.rejected': '{name}: {reason}',
    'upload.rejectedTypeReason': 'File type not permitted',
    'upload.rejectedSizeReason': 'File exceeds the maximum size of {max}',
    'upload.progress': '{percent}% uploaded',
    'editor.savedPrefix': 'Saved {relative}',
    'editor.saving': 'Saving…',
    'editor.saveFailed': 'Save failed. Your text was kept on this screen.',
    'editor.retry': 'Retry save',
    'editor.insertNode': 'Insert {node}',
    'editor.slashMenu': 'Insert menu',
    'editor.readOnly': 'Read-only',
    'editor.wordCount': '{count} spoken words',
    'editor.hookLabel': 'Hook',
    'editor.sectionLabel': 'Section',
    'editor.directionLabel': 'Direction',
    'editor.brollLabel': 'B-roll',
    'editor.ctaLabel': 'Call to action',
    'editor.paragraphLabel': 'Paragraph',
    'editor.canvasLabel': 'Script editor',
    'drag.lifted': '{item} selected. Use the arrow keys to move, space to drop, escape to cancel.',
    'drag.movedTo': '{target}, valid target',
    'drag.noValidTargets': 'No valid target available',
    'drag.dropped': '{item} moved to {target}',
    'drag.cancelled': 'Move cancelled',
    'drag.notDraggable': 'Cannot move: {reason}',
    'drag.rejected': 'The server refused this move. The item returned to its original position.',
    'drag.instructions': 'Space to select, arrow keys to move, space to drop, escape to cancel',
    'calendar.month': 'Month',
    'calendar.week': 'Week',
    'calendar.agenda': 'Agenda',
    'calendar.moreItems': '+{count}',
    'calendar.today': 'Today',
    'calendar.createAt': 'Create on {date}',
    'calendar.timezoneLabel': 'Timezone: {zone}',
    'calendar.emptyDay': 'No items scheduled',
    'calendar.gridLabel': 'Editorial calendar',
    'shell.skipToContent': 'Skip to content',
    'shell.topbar': 'Top bar',
    'shell.navigation': 'Primary navigation',
    'shell.metaRail': 'Side panel',
    'shell.collapseRail': 'Collapse navigation',
    'shell.expandRail': 'Expand navigation',
    'shell.drawerRegion': 'Detail panel',
    'shell.routeAnnounce': 'Navigated to {title}',
  },
} as const;

export type StringKey = keyof (typeof STRINGS)['pt-BR'];

/** Every key must exist in every locale; the test asserts it. */
export function translate(
  key: StringKey,
  locale: Locale = DEFAULT_LOCALE,
  vars: Record<string, string | number> = {},
): string {
  const table = STRINGS[locale] as Record<string, string>;
  const template = table[key];
  if (template === undefined) {
    throw new Error(`missing string "${key}" for locale "${locale}"`);
  }
  return template.replace(/\{(\w+)\}/g, (_m, name: string) => String(vars[name] ?? `{${name}}`));
}

/**
 * §14.5 — every label region declares a truncation strategy.
 *
 * pt-BR runs longer than en; a layout that only ever saw English text breaks
 * the first time it is translated, so the strategy is declared per region
 * rather than discovered in production.
 */
export const TRUNCATION_STRATEGIES = ['ellipsis', 'wrap', 'two-line-clamp', 'scroll'] as const;
export type TruncationStrategy = (typeof TRUNCATION_STRATEGIES)[number];

/** Growth headroom the length-stress test applies (AC-5). */
export const LENGTH_STRESS_RATIO = 1.3;

/** Produce a string 30% longer, preserving word shape, for the stress test. */
export function stressString(value: string, ratio = LENGTH_STRESS_RATIO): string {
  const target = Math.ceil(value.length * ratio);
  let out = value;
  while (out.length < target) out += out.length % 2 === 0 ? 'a' : 'o';
  return out;
}
