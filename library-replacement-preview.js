/* Read-only presentation of the existing library replacement assessments. */
(function (root) {
  'use strict';
  const blockers = {
    'profile-unverified': 'Для выбранной версии Core нет подтверждённого профиля правила.',
    'information-only': 'Заголовок используется в информационном режиме.',
    'source-unverified': 'Не подтверждены активное прямое подключение и фактический поставщик библиотеки.',
    'usage-incomplete': 'Полнота распознавания используемого API не подтверждена.',
    'dependencies-unverified': 'Не подтверждена возможность переноса зависимостей.',
    'attachments-present': 'В исходном UBI/UBL есть вложения. Требуется сохранить целостность пакета.',
    'api-unconfirmed': 'Есть вызовы с неподтверждённым типом, поставщиком или API.',
    'api-unsupported': 'Есть неподдерживаемые операции или частично совместимые возможности.',
    'mapping-missing': 'Для части используемого API отсутствует описание преобразования.',
    'automatic-mode-unverified': 'Автоматический режим для всей библиотеки не подтверждён проверкой компиляцией.'
  };
  const unique = entries => [...new Set(entries.filter(Boolean).map(entry => entry.trim()))].filter(Boolean);

  function build(assessment, profile, source, files = []) {
    const { rule } = assessment;
    const groups = { confirmed: [], manual: [], unresolved: [] };
    for (const { use, mapping, comparison } of assessment.matches) {
      const status = comparison?.status ?? 'unconfirmed';
      const row = {
        subject: use.subject, callback: use.callback,
        line: Number.isInteger(use.offset) ? source.slice(0, use.offset).split('\n').length : null,
        status: root.ino2ubiLibraryApiCompatibility.labels[status],
        native: comparison?.native, detail: comparison?.detail
      };
      if (!use.confirmed || status === 'unconfirmed' || status === 'absent') {
        groups.unresolved.push(row);
        continue;
      }
      if (mapping && !rule.informational) Object.assign(row, {
        target: mapping.target, arguments: mapping.arguments.detail, returns: mapping.returns.detail,
        adapter: mapping.requiresAdapter
      });
      else if (!rule.informational) {
        row.detail = [row.detail, 'Описание преобразования для этой операции отсутствует.'].filter(Boolean).join(' ');
      }
      if (status === 'compatible' && mapping?.mode === 'direct') groups.confirmed.push(row);
      else groups.manual.push(row);
    }
    const attached = new Map((assessment.attachmentLibraries || []).map(name => [name, []]));
    for (const { path } of files) {
      if (typeof path === 'string') attached.get(path.split('/')[0])?.push(path);
    }
    return {
      source: rule.source, native: rule.native, profile: { board: profile.board, core: profile.core },
      informational: rule.informational, directInclude: assessment.directInclude,
      groups, attached, attachmentCount: files.length,
      dependencyHeaders: assessment.dependencyHeaders || [], service: rule.service,
      dependencyChecks: rule.dependencies.checks, limits: rule.limits,
      reasons: assessment.blockers.map(reason => blockers[reason] || reason)
    };
  }

  function render(document, preview, { showReasons = true } = {}) {
    const make = (tag, content, className) => {
      const element = document.createElement(tag);
      if (content) element.textContent = content;
      if (className) element.className = className;
      return element;
    };
    const container = make('details');
    container.dataset.replacementHeader = preview.source.header;
    const { source, native, profile } = preview;
    container.appendChild(make('summary', source.library + (native.name ? ' → ' + native.name : '')));
    function line(label, value = '') {
      const p = make('p', '', 'diagnostic-advice');
      p.appendChild(make('strong', label));
      if (value) p.appendChild(document.createTextNode(' ' + value));
      container.appendChild(p);
    }
    function list(label, entries) {
      entries = unique(entries);
      if (!entries.length) return;
      line(label);
      const ul = make('ul');
      for (const entry of entries) ul.appendChild(make('li', entry));
      container.appendChild(ul);
    }
    line('Целевой профиль', profile.board + ' Core ' + profile.core + ' · FLProg ' + native.flprog);
    line('Исходный заголовок', '<' + source.header + '>' + (source.referenceVersion ? ' · эталон ' + source.referenceVersion : '') +
      (preview.directInclude ? '' : ' · прямое подключение не подтверждено'));
    line('Режим', preview.informational ? 'Информационный. Сохраните исходный заголовок.' : 'Необязательный перенос на родной API.');
    const nativeHeaders = native.headers.map(header => '<' + header + '>').join(', ');
    line(preview.informational ? 'Справочные родные заголовки' : 'Заголовки для ручной проверки',
      nativeHeaders || 'Подтверждённого родного заголовка нет.');
    if (nativeHeaders && !preview.informational)
      line('Порядок переноса', 'Сначала перенесите вызовы и проверьте совместную сборку. Удаление исходного подключения требует проверки всех зависимостей.');
    const rows = ({ subject, line: sourceLine, status, callback, target, native, detail, arguments: args, returns, adapter }) =>
      [subject + (sourceLine ? ' · строка ' + sourceLine : ''), status, target || native,
        callback && 'Обработчик ' + callback, adapter && 'Требуется адаптер', args, returns, detail]
        .filter(Boolean).map(entry => entry.trim().replace(/\.+$/, '')).filter(Boolean)
        .filter((entry, index, entries) => entries.indexOf(entry) === index).join('. ') + '.';
    list('Подтверждённые соответствия отдельных операций', preview.groups.confirmed.map(rows));
    list(preview.informational ? 'Справочные соответствия API' : 'Рекомендации для ручной адаптации',
      preview.groups.manual.map(rows));
    list('Неподтверждённые соответствия и отсутствующие аналоги', preview.groups.unresolved.map(rows));
    if (!Object.values(preview.groups).some(items => items.length))
      line('Используемый API', 'В проверяемом коде подтверждённые вызовы не найдены.');
    list(preview.informational ? 'Обслуживание родного аналога' : 'Обслуживание', preview.service);
    if (preview.dependencyHeaders.length) line('Зависимости, выявленные в выбранном профиле',
      preview.dependencyHeaders.map(header => '<' + header + '>').join(', '));
    list('Зависимости для проверки перед переносом', preview.dependencyChecks);
    if (preview.attachmentCount) line('Вложения UBI/UBL', 'Файлов в пакете — ' + preview.attachmentCount + '.');
    for (const [name, paths] of preview.attached) {
      if (!paths.length) {
        line('Связанная вложенная библиотека', name);
        continue;
      }
      const details = make('details');
      details.appendChild(make('summary', 'Связанные вложения ' + name + ' · файлов ' + paths.length));
      const ul = make('ul');
      for (const path of paths) ul.appendChild(make('li', path));
      details.appendChild(ul);
      container.appendChild(details);
    }
    line('Ограничения', preview.limits);
    if (showReasons) list('Причины запрета автоматической замены', preview.reasons);
    return container;
  }

  root.ino2ubiLibraryReplacementPreview = Object.freeze({ build, render,
    explain: reasons => reasons.map(reason => blockers[reason] || reason) });
})(window);
