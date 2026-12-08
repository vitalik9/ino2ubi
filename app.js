/**
 * ino2ubi Web — фронтенд для GitHub Pages (только браузер, без сервера)
 */
(function () {
  for (const element of document.querySelectorAll('[data-release-version]')) {
    element.textContent = VERSION;
  }
  for (const element of document.querySelectorAll('time[data-release-date]')) {
    element.dateTime = LAST_UPDATED;
    element.textContent = LAST_UPDATED_LABEL;
  }

  const codeInput = document.getElementById('codeInput');
  const fileIno = document.getElementById('fileIno');
  const btnLoad = document.getElementById('btnLoad');
  const btnSaveProject = document.getElementById('btnSaveProject');
  const compat = window.ino2ubiCompat;
  const diagnosticApi = window.ino2ubiDiagnostics;
  const esp32 = window.ino2ubiEsp32;
  const btnCheckEsp32 = document.getElementById('btnCheckEsp32');
  const coreSelect = document.getElementById('coreVersion');
  const getCoreVersion = () => coreSelect.value;
  const diagnosticsEl = document.getElementById('esp32Diagnostics');
  const btnClear = document.getElementById('btnClear');
  const btnParse = document.getElementById('btnParse');
  const btnParseRemoteXY = document.getElementById('btnParseRemoteXY');
  const btnGenerate = document.getElementById('btnGenerate');
  const btnSuggestParameters = document.getElementById('btnSuggestParameters');
  const btnApplyParameterCandidates = document.getElementById('btnApplyParameterCandidates');
  const candidatesPanel = document.getElementById('parameterCandidates');
  const candidatesBody = document.getElementById('parameterCandidatesBody');
  const candidatesStatus = document.getElementById('parameterCandidatesStatus');
  const blockName = document.getElementById('blockName');
  const blockDesc = document.getElementById('blockDesc');
  // Take the displayed block name from the leading documentation, not the description field.
  function nameFromDescription(comment) {
    const match = String(comment || '').match(/^\s*(?:\*\s*)?Название\s+блока\s*:\s*(.+?)\s*$/im);
    if (!match) return '';
    const original = match[1].trim();
    // Keep the meaningful part of long Arduino identifiers without board suffixes.
    const clean = original.replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/\s+(?:ESP32|ESP8266|Arduino)(?:\s+Core)?$/i, '').trim();
    if (clean.length <= 24) return clean;
    return clean.slice(0, 24).replace(/\s+\S*$/, '').trim() || clean.slice(0, 24);
  }
  const enableInput = document.getElementById('enableInput');
  const allowMultipleInstances = document.getElementById('allowMultipleInstances');
  // Единственный формат экспорта — Code Professional.
  const formatHelp = document.getElementById('formatHelp');
  const remoteXYEepromBox = document.getElementById('remoteXYEepromBox');
  const remoteXYEepromOffset = document.getElementById('remoteXYEepromOffset');
  const remoteXYEepromStatus = document.getElementById('remoteXYEepromStatus');
  const remoteXYBidirectional = document.getElementById('remoteXYBidirectional');
  function showRemoteXYEeprom(data) {
    remoteXYData = data;
    if (!remoteXYEepromBox) return;
    const hasNetNotification = !!(data && data.sections && data.sections.complex && data.sections.complex.some(f => f.type === 'RemoteXYType_NotificationNet'));
    const hasSaved = !!(data && data.eeprom && (data.eeprom.requiredSize || hasNetNotification));
    remoteXYEepromBox.hidden = !data;
    const label = document.getElementById('remoteXYEepromOffsetLabel');
    if (label) label.hidden = !hasSaved;
    if (remoteXYEepromOffset) {
      remoteXYEepromOffset.hidden = !hasSaved;
      remoteXYEepromOffset.disabled = !hasSaved;
    }
    if (hasSaved) {
      remoteXYEepromOffset.max = String(4096 - data.eeprom.requiredSize);
      remoteXYEepromStatus.textContent = 'Сохраняемые поля: ' + (data.eeprom.savedFields.join(', ') || 'системные ключи интернет-уведомлений') +
        '. Размер EEPROM определяется библиотекой при запуске; убедитесь, что достаточно памяти и нет конфликтов с другими блоками.';
    } else if (data) {
      remoteXYEepromStatus.textContent = data.eeprom.protocol === 'legacy' ?
        'Старый формат RemoteXY V19: отметок EEPROM в массиве нет. Выберите «Сохранять в EEPROM» в редакторе для нужных полей и получите новый Arduino-код.' :
        'В этом интерфейсе RemoteXY нет полей с признаком «Сохранять в EEPROM». EEPROM не используется.';
    }
  }
  const varBody = document.getElementById('varBody');
  const funcBody = document.getElementById('funcBody');
  const statusEl = document.getElementById('status');
  const modalEdit = document.getElementById('modalEdit');
  const modalEditTitle = document.getElementById('modalEditTitle');
  const modalEditBody = document.getElementById('modalEditBody');
  const modalSave = document.getElementById('modalSave');
  const modalCancel = document.getElementById('modalCancel');
  const btnHelp = document.getElementById('btnHelp');
  const btnAiGuide = document.getElementById('btnAiGuide');
  const modalHelp = document.getElementById('modalHelp');
  const overview = document.getElementById('helpOverview');
  const guide = document.getElementById('aiGuide');
  const guideText = document.getElementById('aiGuideText');
  const guideStatus = document.getElementById('aiGuideStatus');
  const copyGuide = document.getElementById('btnCopyAiGuide');
  const { text: instruction, filename: guideFilename } = window.ino2ubiAiGuide;
  guideText.value = instruction;
  let helpTrigger;
  function openHelp(trigger, showGuide) {
    helpTrigger = trigger;
    modalHelp.hidden = false;
    overview.open = !showGuide;
    guide.open = showGuide;
    guideStatus.hidden = true;
    guideStatus.textContent = '';
    modalHelp.querySelector('.help-content').scrollTop = 0;
    (showGuide ? copyGuide : overview.querySelector('summary')).focus();
  }
  function closeHelp() {
    modalHelp.hidden = true;
    helpTrigger?.focus();
  }
  btnHelp.addEventListener('click', () => openHelp(btnHelp, false));
  btnAiGuide.addEventListener('click', () => openHelp(btnAiGuide, true));
  document.getElementById('modalHelpClose').addEventListener('click', closeHelp);
  modalHelp.querySelector('.modal-backdrop').addEventListener('click', closeHelp);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modalHelp.hidden) closeHelp();
  });

  copyGuide.addEventListener('click', async () => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(instruction);
        copied = true;
      }
    } catch { /* Local files may have restricted clipboard access. */ }
    if (!copied) {
      guideText.focus();
      guideText.select();
      try { copied = document.execCommand?.('copy'); }
      catch { /* Leave the text selected for manual copying. */ }
    }
    guideStatus.hidden = false;
    guideStatus.textContent = copied ? 'Инструкция скопирована.' : 'Текст выделен. Нажмите Ctrl+C (на Mac ⌘C) для копирования.';
  });
  document.getElementById('btnDownloadAiGuide').addEventListener('click', () => {
    downloadBlob(new Blob([instruction], { type: 'text/plain;charset=utf-8' }), guideFilename);
  });

  let parsedSource = null;
  let remoteXYMode = false;
  let remoteXYPreview = null;
  let remoteXYData = null;
  let packageProject = null, activePackageBlock = null, singleWorkspace = null, editingPackageScope = false;
  let state = {
    variables: {},
    functions: {},
    global_includes: [],
    defines: [],
    extra_declarations: [],
    static_declarations: [],
    global_section_raw: '',
    declaration_order: []
  };

  function setStatus(msg, isError, element = statusEl) {
    element.textContent = msg || '';
    element.classList.toggle('error', !!isError);
    element.classList.toggle('success', !isError && !!msg);
  }

  // All checks are run on «Парсить код», manual check and before export.
  function runChecks(code, parsed, settings = captureWorkspace()) {
    const converter = compat.validateConverterInput(code, parsed, settings.en, settings.multiple, { checkFlow: false });
    const board = esp32.checkEsp32Core(code, parsed, settings.core);
    const api = window.ino2ubiFlprogApiAudit ? window.ino2ubiFlprogApiAudit.analyze(code) : {errors:[],warnings:[],infos:[]};
    const headers = window.ino2ubiLibraryAudit ? window.ino2ubiLibraryAudit.analyze((parsed && parsed.global_includes) || []) : {warnings:[],infos:[]};
    return {
      errors: [...new Set([...converter.errors, ...board.errors, ...api.errors])],
      warnings: [...new Set([...converter.warnings, ...board.warnings, ...api.warnings, ...headers.warnings])],
      infos: [...new Set([...(api.infos || []), ...(headers.infos || [])])]
    };
  }

  function sketchTarget(code) {
    return { label: /\bRemoteXY_CONF_PROGMEM\b/.test(code) ? 'Скетч RemoteXY' : 'Скетч Arduino' };
  }

  function rejectChecks(code, result, target = sketchTarget(code)) {
    if (!result.errors.length) return;
    const issues = diagnosticApi.enrich(code, { errors: result.errors }, target);
    const error = diagnosticApi.failure(issues[0]);
    error.diagnostics = issues;
    throw error;
  }

  function showEsp32Diagnostics(result, code) {
    diagnosticsEl.textContent = '';
    const enriched = Array.isArray(result) ? result : diagnosticApi.enrich(code, result, sketchTarget(code));
    // Keep all diagnostics running internally, but display only actionable errors.
    const issues = diagnosticApi.unique(diagnosticApi.forDisplay(code, enriched).filter(item => item.severity === 'error'));
    diagnosticsEl.hidden = issues.length === 0;
    if (!issues.length) return;
    const heading = document.createElement('strong');
    heading.textContent = 'Проверка ino2ubi / ESP32 Core ' + getCoreVersion() + ': ' + issues.length + ' ошибок';
    diagnosticsEl.appendChild(heading);
    const list = document.createElement('div');
    list.className = 'diagnostic-list';
    for (const issue of issues) {
      const item = document.createElement('div');
      item.className = 'diagnostic-item diagnostic-' + issue.severity;
      const label = document.createElement('div');
      label.className = 'diagnostic-message';
      label.textContent = `[${issue.code}] ${issue.origin}. ${issue.message.replace(` [${issue.code}]`, '')}`;
      item.appendChild(label);
      if (issue.line !== null || issue.target.setting) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'diagnostic-line';
        jump.textContent = issue.line === null ? 'Перейти к настройке' :
          `Строка ${issue.line}, столбец ${issue.column} — перейти к коду`;
        jump.addEventListener('click', () => jumpToDiagnostic(issue));
        item.appendChild(jump);
        if (issue.snippet) {
          const snippet = document.createElement('code');
          snippet.className = 'diagnostic-snippet';
          snippet.textContent = issue.snippet;
          item.appendChild(snippet);
        }
      } else {
        const missing = document.createElement('span');
        missing.className = 'diagnostic-location-unknown';
        missing.textContent = issue.severity === 'info' ? 'Справочная информация — без привязки к строке' : 'Точную строку определить не удалось';
        item.appendChild(missing);
      }
      if (issue.advice) {
        const advice = document.createElement('p');
        advice.className = 'diagnostic-advice';
        advice.textContent = 'Как исправить: ' + issue.advice;
        item.appendChild(advice);
      }
      list.appendChild(item);
    }
    diagnosticsEl.appendChild(list);
  }

  function assertCppSyntax(source, target = {}) {
    const found = window.ino2ubiSyntax.check(source, {
      body: ['setup', 'loop'].includes(target.section), bodySection: target.section,
      template: target.kind === 'group', flow: true
    });
    if (!found) return;
    throw diagnosticApi.failure(diagnosticApi.create({ ...found, target: { ...sketchTarget(source), ...target }, source }));
  }

  function assertFragmentSyntax(project, target = {}) {
    const location = label => [target.label, label].filter(Boolean).join(' · ');
    for (const [section, source] of Object.entries(project.commonCode || {})) {
      if (typeof source === 'string' && source.trim()) assertCppSyntax(source,
        { ...target, kind: 'common', section, label: location('Общий код ' + section) });
    }
    for (const [kind, parts] of [['fragment', project.codeParts], ['group', project.visibilityGroups]]) {
      for (const [index, part] of (parts || []).entries()) if (typeof part?.source === 'string') {
        assertCppSyntax(part.source, { ...target, kind, index, section: part.section, label: location(part.name) });
      }
    }
  }

  function selectSyntaxOffset(control, offset, insertion = false) {
    control.focus();
    control.setSelectionRange(offset, Math.min(offset + (insertion ? 0 : 1), control.value.length));
    const lineHeight = parseFloat(getComputedStyle(control).lineHeight) || 20;
    const line = control.value.slice(0, offset).split('\n').length;
    control.scrollTop = Math.max(0, (line - 3) * lineHeight);
  }

  function jumpToDiagnostic({ target, source, offset, code }) {
    const insertion = code === 'CPP-MISSING-SEMICOLON';
    if (target.blockId != null && packageProject && target.blockId !== activePackageBlock &&
        tree.entries(packageProject.blocks).some(entry => entry.node.id === target.blockId)) {
      selectPackageBlock(target.blockId);
      packageEditor.refresh();
    }
    if (target.kind === 'parameter') {
      if (target.shared && packageProject && Object.hasOwn(packageProject.shared.variables, target.name)) {
        document.querySelector('[data-tab="package"]').click();
        editSharedParameter(target.name);
      } else {
        document.querySelector('[data-tab="variables"]').click();
        Array.from(varBody.querySelectorAll('button')).find(button =>
          button.getAttribute('aria-label') === 'Свойства параметра ' + target.name)?.click();
      }
      return;
    }
    if (target.kind) {
      editingPackageScope = Boolean(target.shared && packageProject);
      document.querySelector('[data-tab="generation"]').click();
      conditionEditor.refresh();
      const control = conditionEditor.openDiagnosticField(target);
      if (control && offset != null && target.loaded && control.value !== source) control.value = source;
      if (control && offset != null && control.value === source) selectSyntaxOffset(control, offset, insertion);
    } else {
      if (codeInput.value !== source && target.loaded) codeInput.value = source;
      if (codeInput.value === source && offset != null) selectSyntaxOffset(codeInput, offset, insertion);
    }
  }

  function showDiagnosticFailure(error, { source = codeInput.value, loaded = false, prefix = '' } = {}) {
    const issues = diagnosticApi.fromError(error, source, sketchTarget(source));
    if (loaded) for (const issue of issues) issue.target.loaded = true;
    showEsp32Diagnostics(issues, source);
    setStatus(prefix + error.message, true);
  }

  function remoteXYChecks(data) {
    // Подсказки RemoteXY не показываются в режиме «только ошибки».
    return { errors: [], warnings: [] };
  }

  btnCheckEsp32.addEventListener('click', function () {
    const code = codeInput.value;
    if (!code.trim() && !packageProject) {
      showEsp32Diagnostics({ errors: ['Исходный код пуст.'], warnings: [] }, code);
      setStatus('Вставьте код ESP32.', true);
      return;
    }
    try {
      let result;
      if (packageProject) {
        buildPackage(currentPackage(), { exporting: true });
        result = { errors: [] };
      } else if (/\bRemoteXY_CONF_PROGMEM\b/.test(code)) {
        assertCppSyntax(code);
        if (getCoreVersion() !== '2.0.17') throw new Error('RemoteXY адаптер проверяется только для ESP32 Core 2.0.17.');
        const workspace = prepareRemoteWorkspace({ ...captureWorkspace(), parsedSource: code },
          remoteXYMode ? { previous: state, previousSource: parsedSource } : undefined);
        result = remoteXYChecks(workspace.remoteData);
      } else {
        assertCppSyntax(code);
        const parsed = parsedSource === code ? state : window.parseArduinoCode(code);
        result = runChecks(code, parsed);
        if (!result.errors.length) {
          assertFragmentSyntax(parsed);
          buildStandalone(code, parsed);
        }
      }
      showEsp32Diagnostics(result, code);
      setStatus(result.errors.length ? 'Найдены ошибки ESP32/ino2ubi: ' + result.errors.length :
        'Проверка ESP32 и ino2ubi: ошибок нет',
        result.errors.length > 0);
    } catch (error) {
      showDiagnosticFailure(error, { source: code });
    }
  });

  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
      document.querySelectorAll('.tab-content').forEach(function (c) { c.classList.remove('active'); });
      tab.classList.add('active');
      var id = 'tab' + tab.dataset.tab.charAt(0).toUpperCase() + tab.dataset.tab.slice(1);
      var content = document.getElementById(id);
      if (content) content.classList.add('active');
    });
  });

  let sourceLoad = 0;
  btnLoad.addEventListener('click', function () { fileIno.click(); });
  fileIno.addEventListener('change', async function () {
    const file = fileIno.files[0];
    if (!file) return;
    const request = ++sourceLoad;
    const targetPackage = packageProject;
    const targetBlock = activePackageBlock;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request !== sourceLoad) return;
      const data = compat.openSourceFile(file.name, bytes);
      if (data.kind === 'code' && (targetPackage !== packageProject || targetBlock !== activePackageBlock))
        throw new Error('Выбранный блок изменился во время чтения файла. Откройте скетч заново.');
      if (data.package !== undefined) {
        openPackageFile(data.package, data.settings.activeBlockId);
        setStatus('Открыт пакет «' + packageProject.name + '».');
        return;
      }
      if (packageProject && data.kind === 'code') {
        loadPackageSketch(data);
        return;
      }
      if (data.kind === 'project') {
        const { workspace, checks } = prepareProjectWorkspace(data);
        if (packageProject) leavePackageMode(workspace);
        else showWorkspace(workspace);
        if (checks) showEsp32Diagnostics(checks, workspace.source);
        const detail = checks ? ' Ошибок: ' + checks.errors.length : ' Черновик. Разберите исходник перед экспортом.';
        const notices = workspace.notices?.length ? ' ' + workspace.notices.join(' ') : '';
        setStatus('Открыт проект ino2ubi: ' + file.name + '.' + detail + notices, checks?.errors.length > 0);
      } else {
        const source = normalizeSource(data.code);
        const { en, multiple, core, eeprom, bidirectional } = captureWorkspace();
        const ws = { ...emptyWorkspace(), name: data.name || 'Custom Block', source, en, multiple, core, eeprom, bidirectional };
        if (/\bRemoteXY_CONF_PROGMEM\b/.test(source)) {
          assertCppSyntax(source, { loaded: true });
          const remote = prepareRemoteWorkspace({ ...ws, parsedSource: source, description: undefined });
          showWorkspace(remote);
          showEsp32Diagnostics(remoteXYChecks(remote.remoteData), source);
          setStatus('Загружен и разобран RemoteXY: ' + file.name);
        } else {
          showWorkspace({ ...ws, description: 'Автоматически сгенерированный блок' });
          setStatus('Исходник загружен: ' + file.name + '. Нажмите «Парсить код» для анализа.');
        }
      }
    } catch (error) {
      if (request !== sourceLoad) return;
      showDiagnosticFailure(error, { loaded: true, prefix: 'Ошибка открытия: ' });
    } finally { if (request === sourceLoad) fileIno.value = ''; }
  });

  function normalizeSource(source) {
    return source.replace(/\r\n?/g, '\n');
  }

  function restoreParsedState(saved, source) {
    if (source === null) return saved;
    const code = normalizeSource(source);
    const restored = code === source ? { ...saved } : JSON.parse(JSON.stringify(saved));
    if (code !== source) normalizeSavedSourcePositions(restored, source);
    const fresh = window.parseArduinoCode(code);
    for (const field of ['global_section_raw', 'global_declarations_raw', 'entry_points', 'declaration_order'])
      restored[field] = fresh[field];
    // Keep indexed slots consumed by confirmed parameters empty.
    for (const field of ['extra_declarations', 'static_declarations']) {
      restored[field] = fresh[field];
      for (const info of Object.values(restored.variables)) {
        const raw = info.candidateRawDeclaration;
        if (info.role === 'parameter' && info.candidateSourceType && raw?.field === field &&
            Number.isInteger(raw.index) && fresh[field][raw.index] && saved[field]?.[raw.index] === '')
          restored[field][raw.index] = '';
      }
    }
    return restored;
  }

  function prepareProjectWorkspace(data) {
    const restored = compat.restoreSettings(data.settings);
    const source = normalizeSource(data.code);
    const last = data.parsedSource === null ? null : normalizeSource(data.parsedSource);
    let workspace = { source, parsedSource: last, state: data.parsed, name: restored.blockName || 'Custom Block',
      description: restored.blockDescription, en: restored.enableInput, multiple: restored.allowMultipleInstances,
      core: restored.targetProfile.slice('esp32-arduino-'.length), eeprom: String(data.settings.remoteXYEepromOffset ?? '0'),
      bidirectional: Boolean(data.settings.remoteXYBidirectional ?? true) };
    if (last === null) return { workspace, checks: null };
    let checks;
    if (/\bRemoteXY_CONF_PROGMEM\b/.test(last)) {
      if (data.settings.remoteXYBidirectional == null) {
        const { input, output, complex, other } = window.parseRemoteXYWiFi(last).sections;
        const sourceNames = new Set([...input, ...output, ...complex, ...other].map(field => field.name));
        if (input.length && Object.keys(data.parsed.variables).length) {
          workspace.bidirectional = input.every(({ name }) => ['_set', '_apply'].every(suffix =>
            !sourceNames.has(name + suffix) && data.parsed.variables[name + suffix]?.role === 'input'));
        }
      }
      workspace = prepareRemoteWorkspace(workspace, { previous: data.parsed, previousSource: last });
      checks = remoteXYChecks(workspace.remoteData);
    } else {
      workspace.state = restoreParsedState(data.parsed, data.parsedSource);
      checks = runChecks(last, workspace.state, workspace);
      if (!checks.errors.length) buildStandalone(last, workspace.state, workspace);
    }
    return { workspace, checks: last === source ? checks : null };
  }

  function normalizeSavedSourcePositions(parsed, source) {
    // The textarea folds CRLF into LF, but saved positions can still count both characters.
    const carriageReturns = Array.from(source.matchAll(/\r\n/g), match => match.index);
    function shiftOffsets(item, fields) {
      for (const field of fields) {
        const position = item[field];
        if (!Number.isInteger(position)) continue;
        let low = 0, high = carriageReturns.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (carriageReturns[middle] < position) low = middle + 1;
          else high = middle;
        }
        item[field] = position - low;
      }
    }
    const normalize = value => typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : value;
    for (const info of Object.values(parsed.variables)) shiftOffsets(info, ['position']);
    for (const def of parsed.defines) {
      shiftOffsets(def, ['position']);
      if (def.raw) def.raw = normalize(def.raw);
      def.value = normalize(def.value);
    }
    for (const info of Object.values(parsed.functions)) {
      shiftOffsets(info, ['paramsOpen', 'bodyOpen', 'start', 'end']);
      info.body = normalize(info.body);
      const params = normalize(info.params);
      if (params !== info.params) {
        info.params = params;
        info.parsed_params = parseFunctionParams(params);
      }
    }
  }

  coreSelect.addEventListener('change', function () {
    if (remoteXYMode) {
      parsedSource = null;
      remoteXYMode = false;
      remoteXYPreview = null;
      showRemoteXYEeprom(null);
      setStatus('Версия Core изменена. Повторите парсинг RemoteXY (поддерживается 2.0.17).', true);
      return;
    }
    conditionEditor.refresh();
    if (parsedSource && parsedSource === codeInput.value) {
      const checks = runChecks(codeInput.value, state);
      showEsp32Diagnostics(checks, codeInput.value);
      setStatus('Целевая версия ESP32 Core: ' + getCoreVersion() + '. Ошибок: ' + checks.errors.length, checks.errors.length > 0);
    } else {
      diagnosticsEl.textContent = '';
      diagnosticsEl.hidden = true;
      setStatus('Целевая версия ESP32 Core: ' + getCoreVersion() + '. Нажмите «Парсить код» для проверки.');
    }
  });

  btnClear.addEventListener('click', function () {
    codeInput.value = '';
    fileIno.value = '';
    if (!packageProject) blockName.value = '';
    blockDesc.value = '';
    enableInput.checked = false;
    allowMultipleInstances.checked = false;
    if (remoteXYEepromOffset) remoteXYEepromOffset.value = '0';
    parsedSource = null;
    remoteXYMode = false;
    remoteXYPreview = null;
    showRemoteXYEeprom(null);
    state = { variables: {}, functions: {}, global_includes: [], defines: [], extra_declarations: [], static_declarations: [] };
    renderVariables(); renderFunctions();
    if (packageProject) packageEditor.refresh();
    diagnosticsEl.textContent = '';
    diagnosticsEl.hidden = true;
    setStatus('Очищено');
  });

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  btnSaveProject.addEventListener('click', function () {
    const project = compat.makeProject(codeInput.value, state, {
      blockName: blockName.value, blockDescription: blockDesc.value, enableInput: enableInput.checked, allowMultipleInstances: allowMultipleInstances.checked,
      remoteXYEepromOffset: remoteXYMode && remoteXYEepromOffset ? remoteXYEepromOffset.value : '0',
      remoteXYBidirectional: !!(remoteXYBidirectional && remoteXYBidirectional.checked),
      parsedSource: packageProject ? undefined : parsedSource,
      activeBlockId: packageProject ? activePackageBlock : undefined,
      exportMode: 'professional', targetProfile: 'esp32-arduino-' + getCoreVersion()
    });
    if (packageProject) project.package = currentPackage();
    const filename = (packageProject?.name || blockName.value || 'block').replace(/[^A-Za-z0-9_-]/g, '_') + '.i2u.json';
    downloadBlob(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json;charset=utf-8' }), filename);
    setStatus('Проект .i2u.json сохранён.');
  });

  function escapeHtml(s) {
    if (s == null) return '';
    var div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }
  function escapeAttr(s) {
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderVariables({ keepCandidates = false } = {}) {
    if (!keepCandidates) closeParameterCandidates();
    conditionEditor.refresh();
    varBody.innerHTML = '';
    var vars = state.variables || {};
    var defines = state.defines || [];
    Object.keys(vars).forEach(function (name) {
      var info = vars[name];
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + escapeHtml(info.name || name) + '</td><td>' + escapeHtml(info.type || '') + '</td><td>' + escapeHtml(info.role || 'variable') + '</td><td>' + escapeHtml(info.alias || name) + '</td><td>' + escapeHtml(info.default != null ? String(info.default) : '') + '</td>';
      tr.dataset.type = 'variable';
      tr.dataset.key = name;
      // При повторном открытии берём актуальное состояние переменной из state, а не захваченное в замыкании
      tr.addEventListener('dblclick', function () {
        const current = state.variables[name];
        if (current.role === 'parameter' && (current.candidateSourceType || state.remoteXYUser?.variables[name]))
          editDeclaredParameter(name, current, false);
        else openEditVariable(name, current, tr);
      });
      const properties = tr.insertCell();
      if (info.role === 'parameter' && (!remoteXYMode || state.remoteXYUser?.variables[name]?.role === 'parameter'))
        addParameterPropertiesButton(properties, name, () => editDeclaredParameter(name, state.variables[name], false));
      varBody.appendChild(tr);
    });
    defines.forEach(function (d, idx) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + escapeHtml(d.name || '') + '</td><td>' + escapeHtml(d.type || 'String') + '</td><td>' + escapeHtml(d.role || 'global') + '</td><td>' + escapeHtml(d.alias || d.name || '') + '</td><td>' + escapeHtml(d.value != null ? String(d.value) : '') + '</td>';
      tr.dataset.type = 'define';
      tr.dataset.key = String(idx);
      // Также для #define всегда читаем актуальные данные из state
      tr.addEventListener('dblclick', function () {
        const current = state.defines[idx];
        if (current.role === 'parameter' && (current.candidateSourceType || remoteXYMode)) editDeclaredParameter(current.name, current, true);
        else openEditDefine(idx, current, tr);
      });
      const properties = tr.insertCell();
      if (d.role === 'parameter')
        addParameterPropertiesButton(properties, d.name, () => editDeclaredParameter(state.defines[idx].name, state.defines[idx], true));
      varBody.appendChild(tr);
    });
  }

  const parameterForms = { input: 'Поле ввода', select: 'Выпадающий список', radio: 'Переключатель', checkbox: 'Флажок' };
  const parameterScopes = { instance: 'Экземпляр', common: 'Общая' };
  const parameterPurposes = { timing: 'Время', calibration: 'Калибровка', threshold: 'Порог', flag: 'Флаг', setting: 'Настройка' };

  function addParameterPropertiesButton(cell, name, open) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary parameter-properties';
    button.textContent = 'Свойства';
    button.setAttribute('aria-label', 'Свойства параметра ' + name);
    button.addEventListener('click', open);
    button.addEventListener('dblclick', event => event.stopPropagation());
    cell.appendChild(button);
  }

  function setParameterOptions(select, entries, value) {
    select.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
    if (entries.some(([key]) => key === value)) select.value = value;
  }

  function openParameterEditor(info, defaults, staged, save, packageScope = false) {
    const professional = window.ino2ubiProfessional;
    const template = document.getElementById('parameterEditorTemplate');
    modalEditBody.replaceChildren(template.content.cloneNode(true));
    modalEditTitle.textContent = 'Свойства параметра ' + info.name;
    const field = suffix => document.getElementById('parameter' + suffix);
    const type = field('Type'), scope = field('Scope'), form = field('Form');
    const defaultInput = field('Default'), booleanDefault = field('BooleanDefault');
    const choices = field('Choices'), rows = field('ChoiceRows'), bounds = field('Bounds');
    const status = field('EditorStatus');
    const returnFocus = document.activeElement;
    field('EditorHint').hidden = !staged;
    field('Name').value = info.name;
    field('Description').value = info.description ?? '';
    field('Minimum').value = info.minimumValue ?? '';
    field('Maximum').value = info.maximumValue ?? '';
    setParameterOptions(type, Object.keys(defaults).map(key => [key, key]), info.type);
    type.disabled = type.options.length < 2;
    setParameterOptions(scope, Object.entries(parameterScopes), info.scope ?? 'instance');
    scope.disabled = packageScope;

    function fillBoolean(select, options, value) {
      setParameterOptions(select, options.booleanChoices.map(option => [option.value, option.value]));
      try {
        select.value = professional.validateParameterDefault(info.name, { type: type.value, default: value });
      } catch (_) {
        select.selectedIndex = -1;
      }
    }

    function addChoice(choice) {
      const row = document.createElement('div');
      row.className = 'form-row parameter-choice';
      const options = professional.parameterEditorOptions({ type: type.value });
      const value = document.createElement(options.boolean ? 'select' : 'input');
      const label = document.createElement('input');
      value.setAttribute('aria-label', 'Значение варианта');
      label.setAttribute('aria-label', 'Подпись варианта');
      label.placeholder = 'Подпись';
      if (options.boolean) fillBoolean(value, options, choice?.value);
      else {
        value.placeholder = 'Значение';
        value.value = choice?.value ?? '';
      }
      label.value = choice?.label ?? '';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-secondary parameter-properties';
      remove.textContent = 'Убрать';
      remove.addEventListener('click', () => row.remove());
      row.append(value, label, remove);
      rows.appendChild(row);
      return value;
    }

    function showFormFields() {
      const options = professional.parameterEditorOptions({ type: type.value, species: form.value });
      const properties = options.forms[form.value];
      bounds.hidden = !properties.limits;
      choices.hidden = !properties.choices;
      if (!choices.hidden && !rows.children.length) options.booleanChoices.forEach(addChoice);
    }

    function showTypeFields(value, selectedForm) {
      const options = professional.parameterEditorOptions({ type: type.value });
      setParameterOptions(form, Object.keys(options.forms).map(key => [key, parameterForms[key]]), selectedForm);
      defaultInput.hidden = options.boolean;
      booleanDefault.hidden = !options.boolean;
      defaultInput.labels[0].hidden = defaultInput.hidden;
      booleanDefault.labels[0].hidden = booleanDefault.hidden;
      if (options.boolean) fillBoolean(booleanDefault, options, value);
      else defaultInput.value = value ?? professional.validateParameterDefault(info.name, { type: type.value });
      showFormFields();
    }

    if (type.value === info.type) (info.choices ?? []).forEach(addChoice);
    const initial = professional.parameterEditorOptions(info);
    showTypeFields(type.value === info.type ? info.default : defaults[type.value], initial.species);
    type.addEventListener('change', () => {
      rows.replaceChildren();
      field('Minimum').value = field('Maximum').value = '';
      showTypeFields(defaults[type.value], form.value);
    });
    form.addEventListener('change', showFormFields);
    document.getElementById('btnAddParameterChoice').addEventListener('click', () => addChoice().focus());

    function close() {
      modalEdit.hidden = true;
      modalEdit.onkeydown = null;
      (returnFocus?.isConnected ? returnFocus : btnSuggestParameters).focus();
    }
    modalCancel.onclick = close;
    modalEdit.onkeydown = event => {
      if (event.key === 'Escape') close();
    };
    modalSave.onclick = function () {
      const changes = {
        name: field('Name').value,
        type: type.value,
        scope: scope.value,
        species: form.value,
        default: booleanDefault.hidden ? defaultInput.value : booleanDefault.value,
        description: field('Description').value,
        choices: choices.hidden ? undefined : Array.from(rows.children, row => {
          const [value, label] = row.children;
          return { value: value.value, label: label.value };
        }),
        minimumValue: bounds.hidden ? undefined : field('Minimum').value.trim() || undefined,
        maximumValue: bounds.hidden ? undefined : field('Maximum').value.trim() || undefined,
        checkboxText: form.value === 'checkbox' ? info.checkboxText : undefined
      };
      try {
        save(changes);
        close();
      } catch (error) {
        status.hidden = false;
        setStatus(error.message, true, status);
      }
    };
    modalEdit.hidden = false;
    field('Name').focus();
  }

  function commitParameterState(code, nextState, options) {
    if (options.remoteWorkspace) {
      showWorkspace(options.remoteWorkspace);
      showEsp32Diagnostics(remoteXYChecks(options.remoteWorkspace.remoteData), code);
      return;
    }
    const checks = runChecks(code, nextState);
    state = nextState;
    renderVariables();
    showEsp32Diagnostics(checks, code);
    setStatus('');
  }

  function editDeclaredParameter(name, info, define) {
    const code = codeInput.value;
    const currentState = state;
    const professional = window.ino2ubiProfessional;
    if (parsedSource !== code) {
      showParameterStatus('Повторите разбор скетча перед редактированием параметров.', true);
      return;
    }
    try {
      const { source, project } = parameterContext(code);
      const candidate = info.candidateSourceType && professional.suggestParameters(source, { retained: new Set([name]) })
        .find(item => item.name === name && (item.origin === 'define') === define);
      if (info.candidateSourceType && !candidate) throw new Error('Параметр больше не соответствует исходному скетчу.');
      const type = info.type || 'String';
      const defaults = candidate ? professional.parameterCandidateDefaults(candidate) : { [type]: define ? info.value : info.default };
      if (!Object.keys(defaults).length || !Object.keys(professional.parameterEditorOptions({ type }).forms).length)
        throw new Error('Тип параметра не поддерживается в редакторе Code Professional.');
      openParameterEditor({ ...info, name: info.alias || name, type, default: define ? info.value : info.default }, defaults, false, changes => {
        if (state !== currentState || codeInput.value !== code || parsedSource !== code)
          throw new Error('Проект изменился. Откройте свойства параметра заново.');
        const options = parameterValidationOptions(project);
        const nextState = candidate
          ? professional.applyParameterCandidates(source, [{ candidate, changes, update: true }], options)
          : professional.updateDeclaredParameter(source, { key: name, define, changes }, options);
        commitParameterState(code, nextState, options);
        showParameterStatus('Свойства параметра сохранены.');
      });
    } catch (error) {
      showParameterStatus(error.message, true);
    }
  }

  function showParameterStatus(message, isError) {
    candidatesStatus.hidden = !message;
    setStatus(message, isError, candidatesStatus);
  }

  function closeParameterCandidates() {
    candidatesPanel.hidden = true;
    candidatesBody.replaceChildren();
    btnApplyParameterCandidates.disabled = true;
    btnApplyParameterCandidates.onclick = null;
    showParameterStatus('');
  }

  document.getElementById('btnCancelParameterCandidates').addEventListener('click', function () {
    closeParameterCandidates();
    btnSuggestParameters.focus();
  });
  codeInput.addEventListener('input', function () {
    closeParameterCandidates();
    conditionEditor.refresh();
  });

  btnSuggestParameters.addEventListener('click', function () {
    closeParameterCandidates();
    const code = codeInput.value;
    if (!code.trim() || parsedSource !== code) {
      showParameterStatus('Вставьте или загрузите скетч и нажмите «Парсить код».', true);
      return;
    }
    try {
      const professional = window.ino2ubiProfessional;
      const { source, project } = parameterContext(code);
      const candidates = professional.suggestParameters(source, { state: project })
        .filter(candidate => !remoteXYMode || !window.reservedRemoteXYName(remoteXYData, candidate.name));
      if (!candidates.length) {
        showParameterStatus('Подходящие кандидаты не найдены.');
        return;
      }
      const selections = candidates.map(function (candidate) {
        const row = candidatesBody.insertRow();
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('aria-label', 'Выбрать ' + candidate.name);
        row.insertCell().appendChild(checkbox);
        const selection = { candidate, checkbox, changes: undefined };
        const cells = Array.from({ length: 6 }, () => row.insertCell());
        function render() {
          const info = { ...candidate, ...selection.changes };
          const value = selection.changes ? info.default : candidate.sourceValue;
          [info.name, info.type, value, parameterForms[info.species], parameterScopes[info.scope],
            [parameterPurposes[candidate.purpose], info.description].filter(Boolean).join(' · ')]
            .forEach((text, index) => { cells[index].textContent = text; });
          checkbox.setAttribute('aria-label', 'Выбрать ' + info.name);
        }
        render();
        addParameterPropertiesButton(row.insertCell(), candidate.name, () => {
          try {
            const defaults = professional.parameterCandidateDefaults(candidate);
            if (!Object.keys(defaults).length) throw new Error('Исходное значение параметра не представимо в поддерживаемых типах.');
            openParameterEditor({ ...candidate, ...selection.changes }, defaults, true, changes => {
              if (!row.isConnected || codeInput.value !== code || parsedSource !== code)
                throw new Error('Скетч изменился. Повторите разбор и поиск параметров.');
              selection.changes = changes;
              render();
            });
          } catch (error) {
            showParameterStatus(error.message, true);
          }
        });
        return selection;
      });
      candidatesPanel.hidden = false;
      btnApplyParameterCandidates.onclick = function () {
        const confirmations = selections.filter(({ checkbox }) => checkbox.checked).map(({ candidate, changes }) => ({ candidate, changes }));
        if (!confirmations.length) return;
        if (codeInput.value !== code || parsedSource !== code) {
          closeParameterCandidates();
          showParameterStatus('Скетч изменился. Повторите разбор и поиск параметров.', true);
          return;
        }
        try {
          const options = parameterValidationOptions(project);
          const nextState = professional.applyParameterCandidates(source, confirmations, options);
          commitParameterState(code, nextState, options);
        } catch (error) {
          showParameterStatus('Ошибка применения параметров. ' + error.message, true);
          return;
        }
        showParameterStatus('Применено параметров: ' + confirmations.length + '.');
        btnSuggestParameters.focus();
      };
    } catch (error) {
      closeParameterCandidates();
      showParameterStatus('Ошибка поиска параметров. ' + error.message, true);
    }
  });

  candidatesBody.addEventListener('change', function () {
    btnApplyParameterCandidates.disabled = !candidatesBody.querySelector('input:checked');
  });

  function refreshRemoteXYEepromPreview() {
    if (!remoteXYMode || !remoteXYPreview || parsedSource !== codeInput.value) return;
    try {
      const built = buildRemoteWorkspace(captureWorkspace());
      remoteXYPreview['setup()'].body = built.setupCode;
      renderFunctions();
    } catch (error) {
      setStatus(error.message, true);
    }
  }

  function buildRemoteWorkspace(workspace, userState = workspace.state.remoteXYUser, data, projection) {
    return window.buildRemoteXYUbi(workspace.parsedSource, workspace.name, {
      eepromOffset: workspace.eeprom, bidirectional: workspace.bidirectional, description: workspace.description, userState, projection,
      aliases: Object.fromEntries(Object.entries(workspace.state.variables).map(([name, info]) => [name, info.alias]))
    }, data);
  }

  function prepareRemoteWorkspace(workspace, { previous, previousSource, userDraft } = {}) {
    if (workspace.core !== '2.0.17') throw new Error('RemoteXY: выберите ESP32 Core 2.0.17.');
    const code = workspace.parsedSource;
    const data = window.parseRemoteXYWiFi(code);
    const projection = window.remoteXYProjectUserSource(code, data);
    const { source } = projection;
    let user = userDraft;
    let notices = [];
    if (!user) {
      if (previous?.remoteXYUser) {
        const oldSource = previousSource === code ? source :
          window.remoteXYUserSource(previousSource, window.parseRemoteXYWiFi(previousSource));
        ({ draft: user, notices } = reconcileSketch(source, oldSource, previous.remoteXYUser, true));
      } else {
        user = window.parseArduinoCode(source);
      }
    }
    const userParameters = Object.entries(user.variables).filter(([, info]) => info.role === 'parameter');
    const userDefines = user.defines.filter(info => info.role === 'parameter');
    const userState = window.remoteXYHasUserCode(source, user) ? user : null;
    if (userState) {
      const { errors } = runChecks(source, userState, { ...workspace, en: false, multiple: false });
      if (errors.length) {
        const issues = diagnosticApi.enrich(source, { errors }, sketchTarget(code)).map(found => diagnosticApi.create({
          ...found, source: code, offset: found.offset == null ? null : projection.originalOffset(found.offset)
        }));
        const error = new Error(issues[0].message);
        error.diagnostics = issues;
        throw error;
      }
    }
    const built = buildRemoteWorkspace({ ...workspace, state: { variables: previous?.variables || {} } }, userState, data, projection);
    const parsed = { ...built.state, variables: { ...built.state.variables, ...Object.fromEntries(userParameters) },
      defines: userDefines, ...(userState && { remoteXYUser: userState }) };
    return { ...workspace, state: parsed, notices, remote: true, remoteData: built.data,
      description: workspace.description ?? built.description, en: false, multiple: false, remotePreview: {
        'setup()': { name: 'setup', returnType: 'void', params: '', body: built.setupCode },
        'loop()': { name: 'loop', returnType: 'void', params: '', body: built.loopCode }
      } };
  }
  if (remoteXYEepromOffset) remoteXYEepromOffset.addEventListener('input', refreshRemoteXYEepromPreview);
  if (remoteXYBidirectional) remoteXYBidirectional.addEventListener('change', function () {
    if (remoteXYMode && parsedSource === codeInput.value) btnParse.click();
  });

  function renderFunctions() {
    funcBody.innerHTML = '';
    // RemoteXY has no user helper functions in the supplied sketch. Show the
    // actual generated setup/loop code as read-only previews, not FLProg helpers.
    var funcs = remoteXYMode && remoteXYPreview ? remoteXYPreview : (state.functions || {});
    Object.keys(funcs).forEach(function (name) {
      var info = funcs[name];
      var bodyPreview = (info.body || '').length > 50 ? escapeHtml((info.body || '').slice(0, 50) + '…') : escapeHtml(info.body || '');
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + escapeHtml(info.name || name) + '</td><td>' + escapeHtml(info.return_type || 'void') + '</td><td>' + escapeHtml(info.params || '(нет)') + '</td><td title="' + escapeAttr(info.body || '') + '">' + bodyPreview + '</td>';
      tr.dataset.funcName = name;
      if (remoteXYMode) {
        tr.title = 'Просмотр кода RemoteXY; для изменения логики редактируйте исходный скетч';
      } else {
        // Обычные пользовательские функции редактируются без изменений.
        tr.addEventListener('dblclick', function () { openEditFunction(name, state.functions[name], tr); });
      }
      funcBody.appendChild(tr);
    });
  }

  // Dedicated RemoteXY action. Keep the existing auto-detection of RemoteXY
  // in the general parser so old workflows and saved projects still work.
  if (btnParseRemoteXY) btnParseRemoteXY.addEventListener('click', function () {
    const code = codeInput.value;
    if (!/\bRemoteXY_CONF_PROGMEM\b/.test(code)) {
      const message = code.trim()
        ? 'Не найдена RemoteXY_CONF_PROGMEM. Вставьте полный Arduino-код из редактора RemoteXY.'
        : 'Вставьте или откройте Arduino-код, созданный редактором RemoteXY.';
      showEsp32Diagnostics({ errors: [message], warnings: [] }, code);
      setStatus('RemoteXY: ' + message, true);
      return;
    }
    btnParse.click();
  });

  btnParse.addEventListener('click', function () {
    if (packageProject && activePackageBlock === null) {
      setStatus('Сначала добавьте или откройте блок пакета.', true);
      return;
    }
    var code = codeInput.value;
    if (!code.trim()) {
      showEsp32Diagnostics({ errors: ['Исходный код пуст.'], warnings: [] }, code);
      setStatus('Вставьте или загрузите код', true);
      return;
    }
    setStatus('Парсинг…');
    try {
      assertCppSyntax(code);
    } catch (error) {
      showDiagnosticFailure(error, { source: code });
      return;
    }
    if (packageProject && /\bRemoteXY_CONF_PROGMEM\b/.test(code)) {
      setStatus('Скетч RemoteXY открывается в режиме одиночного блока.', true);
      return;
    }
    // Dedicated RemoteXY parser: these generated sketches require a packed
    // GUI structure and FLProg-owned Wi-Fi, not ordinary #define processing.
    if (/\bRemoteXY_CONF_PROGMEM\b/.test(code)) {
      try {
        const sameSource = remoteXYMode && parsedSource === code;
        const workspace = prepareRemoteWorkspace({ ...captureWorkspace(), parsedSource: code,
          name: blockName.value.trim() || 'RemoteXY', description: sameSource ? blockDesc.value : undefined },
        remoteXYMode ? { previous: state, previousSource: parsedSource } : undefined);
        showWorkspace(workspace);
        showEsp32Diagnostics(remoteXYChecks(workspace.remoteData), code);
        const contacts = Object.values(state.variables).filter(info => ['input', 'output'].includes(info.role)).length;
        setStatus('RemoteXY распознан: контактов ' + contacts + '. Code Professional доступен.' +
          (workspace.notices.length ? ' ' + workspace.notices.join(' ') : ''));
      } catch (e) {
        showDiagnosticFailure(e, { source: code });
      }
      return;
    }
    remoteXYMode = false;
    remoteXYPreview = null;
    showRemoteXYEeprom(null);
    try {
      let warnings = [];
      if (parsedSource !== code) {
        const { leading_comment, draft, validate, notices } = reconcileSketch(code, parsedSource, state);
        if (validate || packageProject) buildProfessional(code, draft);
        state = draft;
        parsedSource = code;
        warnings = notices;
        if (leading_comment) {
          blockDesc.value = leading_comment;
          const extractedName = nameFromDescription(leading_comment);
          if (extractedName && !packageProject) blockName.value = extractedName;
        }
      }
      renderVariables();
      renderFunctions();
      if (packageProject) packageEditor.refresh();
      var v = Object.keys(state.variables).length;
      var f = Object.keys(state.functions).length;
      var inc = (state.global_includes || []).length;
      var def = (state.defines || []).length;
      if (remoteXYMode && (allowMultipleInstances.checked || enableInput.checked || getCoreVersion() !== '2.0.17'))
        throw new Error('RemoteXY поддерживает один экземпляр, без En, только ESP32 Core 2.0.17.');
      const check = remoteXYMode ? remoteXYChecks(window.parseRemoteXYWiFi(code)) : runChecks(code, state);
      if (!packageProject && !check.errors.length) {
        assertFragmentSyntax(state);
        buildStandalone(code, state);
      }
      showEsp32Diagnostics(check, code);
      setStatus('Найдено: переменных ' + v + ', функций ' + f + ', #include ' + inc + ', #define ' + def +
        '. Ошибок: ' + check.errors.length + (warnings.length ? '. ' + warnings.join(' ') : ''),
        check.errors.length > 0);
    } catch (e) {
      conditionEditor.refresh();
      showDiagnosticFailure(e, { source: code });
    }
  });

  function openEditVariable(name, info, tr) {
    modalEditTitle.textContent = 'Переменная: ' + name;
    if (remoteXYMode) {
      // Direction/type/initial value are dictated by the packed RemoteXY GUI.
      // Only the label on the FLProg pin is customizable.
      modalEditBody.innerHTML = '<p class="hint">RemoteXY: тип и направление сигнала заданы интерфейсом телефона. Можно изменить только подпись контакта FLProg.</p>' +
        '<div class="form-row"><label>Псевдоним контакта FLProg</label><input type="text" id="editAlias" value="' + escapeAttr(info.alias || name) + '"></div>';
      modalEdit.hidden = false;
      modalSave.onclick = function () {
        var alias = document.getElementById('editAlias').value.trim();
        if (!alias) { setStatus('Псевдоним не может быть пустым', true); return; }
        if (Object.entries(state.variables).some(function ([key, v]) { return key !== name && v.alias === alias; })) {
          setStatus('Такой псевдоним уже используется другим контактом RemoteXY.', true); return;
        }
        state.variables[name].alias = alias;
        tr.cells[3].textContent = alias;
        modalEdit.hidden = true;
        setStatus('Псевдоним сохранён и будет использован при генерации .ubi.');
      };
      modalCancel.onclick = function () { modalEdit.hidden = true; };
      return;
    }
    var roleOpt = (info.role || '') === 'variable' ? 'selected' : '';
    var inputOpt = (info.role || '') === 'input' ? 'selected' : '';
    var outputOpt = (info.role || '') === 'output' ? 'selected' : '';
    var parOpt = (info.role || '') === 'parameter' ? 'selected' : '';
    modalEditBody.innerHTML = '<div class="form-row"><label>Роль</label><select id="editRole"><option value="variable" ' + roleOpt + '>variable</option><option value="input" ' + inputOpt + '>input</option><option value="output" ' + outputOpt + '>output</option><option value="parameter" ' + parOpt + '>parameter</option></select></div><div class="form-row"><label>Псевдоним</label><input type="text" id="editAlias" value="' + escapeAttr(info.alias || name) + '"></div><div class="form-row"><label>По умолчанию</label><input type="text" id="editDefault" value="' + escapeAttr(info.default != null ? String(info.default) : '') + '"></div>';
    modalEdit.hidden = false;
    modalSave.onclick = function () {
      var role = document.getElementById('editRole').value;
      var alias = document.getElementById('editAlias').value;
      var def = document.getElementById('editDefault').value.trim();
      // Псевдоним может содержать любые символы, в том числе пробелы и русские буквы
      if (!alias.trim()) { setStatus('Псевдоним не может быть пустым', true); return; }
      const updated = { ...state.variables[name], role, alias, default: def || null };
      if (role !== info.role || !['parameter', 'input', 'output'].includes(role)) {
        delete updated.conditionType;
        delete updated.condition;
      }
      if (!commitManualEdit({ ...state, variables: { ...state.variables, [name]: updated } })) return;
      tr.cells[2].textContent = role;
      tr.cells[3].textContent = alias;
      tr.cells[4].textContent = def;
      modalEdit.hidden = true;
      if (role !== info.role) renderVariables({ keepCandidates: true });
      else conditionEditor.refresh();
      setStatus('Сохранено');
    };
    modalCancel.onclick = function () { modalEdit.hidden = true; };
  }

  function openEditDefine(idx, d, tr) {
    modalEditTitle.textContent = '#define: ' + (d.name || '');
    var types = ['int', 'long', 'unsigned long', 'float', 'byte', 'char', 'String', 'bool', 'boolean'];
    var opts = types.map(function (t) { return '<option value="' + t + '"' + ((d.type || 'String') === t ? ' selected' : '') + '>' + t + '</option>'; }).join('');
    modalEditBody.innerHTML = '<div class="form-row"><label>Имя</label><input type="text" id="editDefineName" value="' + escapeAttr(d.name || '') + '"></div><div class="form-row"><label>Значение</label><input type="text" id="editDefineValue" value="' + escapeAttr(d.value != null ? String(d.value) : '') + '"></div><div class="form-row"><label>Тип</label><select id="editDefineType">' + opts + '</select></div><div class="form-row"><label>Роль</label><select id="editDefineRole"><option value="global"' + ((d.role || '') === 'global' ? ' selected' : '') + '>global</option><option value="parameter"' + ((d.role || '') === 'parameter' ? ' selected' : '') + '>parameter</option></select></div>';
    modalEdit.hidden = false;
    modalSave.onclick = function () {
      var name = document.getElementById('editDefineName').value.trim();
      var value = document.getElementById('editDefineValue').value.trim();
      var type = document.getElementById('editDefineType').value;
      var role = document.getElementById('editDefineRole').value;
      if (!name) { setStatus('Имя не может быть пустым', true); return; }
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { setStatus('Имя: буквы, цифры, подчёркивание', true); return; }
      const properties = role === 'parameter' && role === d.role && name === d.name && type === d.type ? d : {};
      const defines = [...state.defines];
      defines[idx] = { ...properties, name, value, type, role, position: d.position };
      if (role === 'parameter' && d.role === 'parameter') {
        Object.assign(defines[idx], { conditionType: d.conditionType, condition: d.condition, scope: d.scope });
      }
      if (!commitManualEdit({ ...state, defines })) return;
      tr.cells[0].textContent = name;
      tr.cells[1].textContent = type;
      tr.cells[2].textContent = role;
      tr.cells[3].textContent = properties.alias || name;
      tr.cells[4].textContent = value;
      modalEdit.hidden = true;
      if (role !== d.role || name !== d.name) renderVariables({ keepCandidates: true });
      else conditionEditor.refresh();
      setStatus('Сохранено');
    };
    modalCancel.onclick = function () { modalEdit.hidden = true; };
  }

  function openEditFunction(name, info, tr) {
    modalEditTitle.textContent = 'Функция: ' + (info.name || name);
    modalEditBody.innerHTML = '<div class="form-row"><label>Тело функции</label><textarea id="editFuncBody">' + escapeAttr(info.body || '') + '</textarea></div>';
    modalEdit.hidden = false;
    modalSave.onclick = function () {
      var body = document.getElementById('editFuncBody').value;
      const functions = { ...state.functions, [name]: { ...state.functions[name], body } };
      if (!commitManualEdit({ ...state, functions })) return;
      var preview = body.length > 50 ? body.slice(0, 50) + '…' : body;
      tr.cells[3].textContent = preview;
      tr.cells[3].title = body;
      modalEdit.hidden = true;
      conditionEditor.refresh();
      setStatus('Сохранено');
    };
    modalCancel.onclick = function () { modalEdit.hidden = true; };
  }


  // The En checkbox changes which names are reserved and what is exported: re-run the checks at once.
  enableInput.addEventListener('change', function () {
    conditionEditor.refresh();
    if (parsedSource === codeInput.value && codeInput.value.trim() && !remoteXYMode) {
      const result = runChecks(codeInput.value, state);
      showEsp32Diagnostics(result, codeInput.value);
      setStatus((enableInput.checked ? 'Вход En включён. ' : 'Вход En отключён. ') + 'Ошибок: ' + result.errors.length, !!result.errors.length);
    }
  });

  allowMultipleInstances.addEventListener('change', function () {
    conditionEditor.refresh();
    if (parsedSource === codeInput.value && codeInput.value.trim() && !remoteXYMode) {
      const result = runChecks(codeInput.value, state);
      showEsp32Diagnostics(result, codeInput.value);
      setStatus(allowMultipleInstances.checked ?
        'Режим: несколько экземпляров. Ошибок: ' + result.errors.length :
        'Режим: один экземпляр. Ошибок: ' + result.errors.length, !!result.errors.length);
    }
  });

  const hasContactVisibility = info => ['input', 'output'].includes(info.role) && Boolean(info.condition);

  function hasGenerationSettings(project) {
    return Boolean(project.conditions?.length || project.codeParts?.length || project.visibilityGroups?.length || project.commonCode || project.autoCommonCode === false ||
      Object.values(project.variables).some(hasContactVisibility));
  }

  function reconcileSketch(code, lastSource, previous, revalidate = false) {
    const { leading_comment, ...fresh } = window.parseArduinoCode(code);
    if (lastSource === null || (!revalidate && /\bRemoteXY_CONF_PROGMEM\b/.test(lastSource)))
      return { leading_comment, draft: fresh, validate: false, notices: [] };
    if (code === lastSource && !revalidate) return { leading_comment, draft: previous, validate: false, notices: [] };

    const original = window.parseArduinoCode(lastSource);
    const editable = ['role', 'alias', 'description', 'type', 'default', 'value', 'species', 'minimumValue', 'maximumValue',
      'choices', 'checkboxText', 'unit', 'scope', 'folder', 'descriptionFormat', 'isInsertWithoutBrackets', 'conditionType', 'condition'];
    const declarations = new Set(), duplicate = new Set();
    for (const entry of [...fresh.declaration_order.filter(item => item.kind === 'variable'), ...fresh.defines]) {
      if (declarations.has(entry.name)) duplicate.add(entry.name);
      declarations.add(entry.name);
    }
    const issues = [];
    let validate = hasGenerationSettings(previous);
    function transfer(name, info, baseline, target) {
      if (info.role === 'parameter' && info.candidateSourceType) return;
      const fields = editable.filter(field => JSON.stringify(info[field]) !== JSON.stringify(baseline?.[field]));
      if (!fields.length && !['input', 'output', 'parameter'].includes(info.role)) return;
      let reason;
      if (!target || !baseline) reason = 'исходное объявление удалено, переименовано или изменило вид';
      else if (duplicate.has(name)) reason = 'в скетче несколько объявлений с таким именем';
      else if (target.type !== baseline.type) reason = `тип исходного объявления изменился с ${baseline.type} на ${target.type}`;
      else if (target.role !== baseline.role && target.role !== info.role) reason = `в скетче роль изменена на ${target.role}`;
      if (reason) issues.push({ name, info, reason });
      else if (fields.length) {
        for (const field of fields) target[field] = info[field];
        validate = true;
      }
    }
    const own = (variables, name) => Object.hasOwn(variables, name) ? variables[name] : undefined;
    for (const [name, info] of Object.entries(previous.variables))
      transfer(name, info, own(original.variables, name), own(fresh.variables, name));
    const defineIndex = parsed => new Map(parsed.defines.map(info => [info.name, info]));
    const oldDefines = defineIndex(original), newDefines = defineIndex(fresh);
    for (const info of previous.defines) transfer(info.name, info, oldDefines.get(info.name), newDefines.get(info.name));

    const replay = window.ino2ubiProfessional.restoreConfirmedParameters(code, fresh, previous);
    const draft = replay.draft;
    validate ||= draft !== fresh;
    for (const field of ['conditions', 'codeParts', 'visibilityGroups', 'commonCode', 'autoCommonCode']) draft[field] = previous[field];

    const notices = [];
    for (const { name, info, reason } of [...issues, ...replay.issues]) {
      const message = `Настройки «${name}» не перенесены: ${reason}.`;
      const label = info.role === 'parameter' ? 'параметр' : 'контакт';
      if (info.condition) {
        throw new Error(`После разбора отсутствует ${label} с условием видимости: ${name}. ${message}`);
      }
      if (generationUses(previous, name))
        throw new Error(`${message} В условиях, группах или фрагментах недоступен ${label}: ${name}.`);
      notices.push(message);
    }
    return { leading_comment, draft, validate, notices };
  }

  function generationUses(project, name) {
    const inCondition = part => part?.parameter === name || part?.parts?.some(inCondition);
    if (project.conditions?.some(condition => condition.parts?.some(inCondition))) return true;
    const groups = project.visibilityGroups || [];
    if (groups.some(group => [group.selector, group.input, group.valueParameter,
      ...(group.inputs || []), ...(group.outputs || []), ...(group.parameters || [])].includes(name))) return true;
    const sources = (project.codeParts || []).map(part => part.source);
    sources.push(...groups.map(group => group.source?.replace(/@\w+@/g, '')));
    sources.push(...Object.values(project.commonCode || {}));
    return sources.some(source => typeof source === 'string' && cppTokens(source).some(token => token.text === name));
  }

  function commitManualEdit(draft) {
    try {
      if (packageProject || hasGenerationSettings(state)) {
        if (parsedSource !== codeInput.value) throw new Error('Скетч изменился. Сначала разберите код.');
        buildProfessional(parsedSource, draft);
      }
      state = draft;
      return true;
    } catch (error) {
      let message = modalEditBody.querySelector('.status');
      if (!message) {
        message = document.createElement('p');
        message.className = 'status';
        message.setAttribute('role', 'alert');
        modalEditBody.appendChild(message);
      }
      setStatus(error.message, true, message);
      return false;
    }
  }

  function professionalBuildOptions(project = state, workspace = captureWorkspace()) {
    const template = window.ino2ubiProfessionalTemplate;
    if (!template) throw new Error('Шаблон Code Professional не загружен.');
    return {
      template,
      name: workspace.name,
      description: workspace.description,
      enableInput: workspace.en,
      allowMultipleInstances: workspace.multiple,
      conditions: project.conditions,
      codeParts: project.codeParts,
      commonCode: project.commonCode,
      autoCommonCode: project.autoCommonCode,
      additionalHeader: '', additionalHeaderFilename: ''
    };
  }

  function buildProfessional(code, project) {
    if (packageProject) return buildPackage(currentPackage({ ...captureWorkspace(), parsedSource: code, state: project }));
    return buildStandalone(code, project);
  }

  function buildStandalone(code, project, workspace) {
    if (!window.ino2ubiProfessional?.build) throw new Error('Генератор Code Professional не загружен.');
    return window.ino2ubiProfessional.build({
      ...professionalBuildOptions(project, workspace),
      state: project,
      source: code,
      setupCode: window.extractFunctionBody(code, 'setup'),
      loopCode: window.extractFunctionBody(code, 'loop')
    });
  }

  const tree = window.ino2ubiPackageEditor;
  const element = id => document.getElementById(id);

  function emptyWorkspace() {
    return { source: '', parsedSource: null, name: 'Custom Block', description: '', en: false, multiple: false,
      core: '2.0.17', state: { variables: {}, functions: {}, global_includes: [], defines: [], extra_declarations: [], static_declarations: [] } };
  }

  function captureWorkspace() {
    return { source: codeInput.value, parsedSource, state, name: blockName.value.trim() || 'Custom Block',
      description: blockDesc.value, en: enableInput.checked, multiple: allowMultipleInstances.checked, core: getCoreVersion(),
      remote: remoteXYMode, remotePreview: remoteXYPreview, remoteData: remoteXYData, eeprom: remoteXYEepromOffset?.value,
      bidirectional: remoteXYBidirectional?.checked };
  }

  function currentPackage(workspace = captureWorkspace()) {
    if (!packageProject || activePackageBlock === null) return packageProject;
    return { ...packageProject, blocks: tree.update(packageProject.blocks, activePackageBlock,
      node => [{ ...node, name: workspace.name, workspace }]) };
  }

  function showWorkspace(workspace) {
    codeInput.value = workspace.source;
    parsedSource = workspace.parsedSource;
    state = workspace.state;
    blockName.value = workspace.name;
    blockDesc.value = workspace.description;
    enableInput.checked = workspace.en;
    allowMultipleInstances.checked = workspace.multiple;
    coreSelect.value = workspace.core || '2.0.17';
    remoteXYMode = Boolean(workspace.remote);
    remoteXYPreview = workspace.remotePreview || null;
    if (remoteXYEepromOffset) remoteXYEepromOffset.value = workspace.eeprom ?? '0';
    if (remoteXYBidirectional) remoteXYBidirectional.checked = workspace.bidirectional ?? true;
    showRemoteXYEeprom(workspace.remote ? workspace.remoteData : null);
    modalEdit.hidden = true;
    modalEdit.onkeydown = null;
    diagnosticsEl.hidden = true;
    diagnosticsEl.replaceChildren();
    setStatus('');
    refreshGenerationContext();
    renderVariables();
    renderFunctions();
  }

  function selectPackageBlock(id) {
    packageProject = currentPackage();
    activePackageBlock = id;
    editingPackageScope = false;
    const node = tree.entries(packageProject.blocks).find(entry => entry.node.id === id)?.node;
    showWorkspace(node ? { ...node.workspace, name: node.name } : emptyWorkspace());
  }

  function buildPackage(project, { exporting = false, removedSharedNames } = {}) {
    const shared = project.shared;
    if (exporting) {
      assertFragmentSyntax(shared, { shared: true, label: 'Пакет «' + project.name + '»' });
      for (const { node } of tree.entries(project.blocks)) if (!tree.isFolder(node)) {
        const target = { blockId: node.id, label: 'Блок «' + node.name + '»' };
        assertCppSyntax(node.workspace.source, target);
        assertFragmentSyntax(node.workspace.state, target);
      }
    }
    if (project.layout === 'flat' && project.blocks.some(tree.isFolder))
      throw new Error('Плоский пакет может содержать только блоки в корне.');
    if (shared.visibilityGroups?.length) throw new Error('Группы видимости задаются в блоках пакета.');
    function leaves(nodes, path = []) {
      return nodes.flatMap(node => {
        const location = [...path, node.name];
        const label = location.join(' / ');
        if (tree.isFolder(node)) {
          const blocks = leaves(node.blocks, location);
          if (!blocks.length && exporting) throw new Error(`В папке «${label}» нет блоков.`);
          return blocks.length ? [{ name: node.name, blocks }] : [];
        }
        const ws = node.workspace;
        if (typeof ws.en !== 'boolean' || typeof ws.multiple !== 'boolean' ||
            !Array.from(coreSelect.options).some(option => option.value === ws.core))
          throw new Error(`Блок «${label}»: недопустимые настройки En, числа экземпляров или ESP32 Core.`);
        if (exporting && ws.source.trim()) {
          const parsed = ws.parsedSource === ws.source ? ws.state : window.parseArduinoCode(ws.source);
          rejectChecks(ws.source, runChecks(ws.source, parsed, ws), { blockId: node.id, label: `Блок «${label}»` });
        }
        if (exporting && (!ws.parsedSource || ws.parsedSource !== ws.source))
          throw new Error(`Разберите скетч блока «${label}».`);
        if (!ws.parsedSource) return [];
        return [{ ...professionalBuildOptions(ws.state, ws), name: node.name, source: ws.parsedSource, state: ws.state, diagnosticBlockId: node.id }];
      });
    }
    const blocks = leaves(project.blocks);
    if (exporting && !blocks.length) throw new Error('Добавьте в пакет хотя бы один блок.');
    let result;
    try {
      result = window.ino2ubiProfessional.build({ ...professionalBuildOptions(shared), name: project.name,
        parameters: shared.variables, removedSharedNames, blocks: blocks.length ? blocks : [{ name: 'Проверка общих настроек' }] });
    } catch (error) {
      if (error.diagnosticTarget && error.diagnosticTarget.blockId == null) Object.assign(error.diagnosticTarget,
        { shared: true, label: `Пакет «${project.name}» · общая область` });
      throw error;
    }
    if (result.headers?.length) throw new Error('Экспорт пакета в один .ubi требует кода без дополнительных генерируемых заголовков.');
    return result;
  }

  function buildExport(notifyDiagnostics = false) {
    let result;
    if (packageProject) result = buildPackage(currentPackage(), { exporting: true });
    else {
      const code = codeInput.value;
      if (!code.trim()) throw new Error('Вставьте код Arduino.');
      assertCppSyntax(code);
      if (parsedSource !== code) {
        if (/\bRemoteXY_CONF_PROGMEM\b/.test(code)) {
          prepareRemoteWorkspace({ ...captureWorkspace(), parsedSource: code },
            remoteXYMode ? { previous: state, previousSource: parsedSource } : undefined);
        } else {
          const parsed = window.parseArduinoCode(code);
          rejectChecks(code, runChecks(code, parsed));
          buildStandalone(code, parsed);
        }
        throw new Error('Сначала нажмите «Парсить код» (после изменений тоже).');
      }
      assertFragmentSyntax(state);
      if (remoteXYMode && (allowMultipleInstances.checked || enableInput.checked || getCoreVersion() !== '2.0.17'))
        throw new Error('RemoteXY поддерживает один экземпляр, без En, только ESP32 Core 2.0.17.');
      const check = remoteXYMode ? remoteXYChecks(window.parseRemoteXYWiFi(code)) : runChecks(code, state);
      if (notifyDiagnostics) showEsp32Diagnostics(check, code);
      rejectChecks(code, check);
      result = remoteXYMode ? buildRemoteWorkspace(captureWorkspace()) : buildProfessional(code, state);
    }
    const integrity = compat.inspectGeneratedXml(result.xml);
    if (!integrity.valid) throw new Error('Повреждены SIXX-ссылки: ' + JSON.stringify(integrity));
    if (result.hpp) throw new Error('Для блока требуется внешний заголовок .hpp. Экспорт одного .ubi невозможен.');
    return result;
  }

  function buildCodePreview() {
    const { xml, warnings } = buildExport();
    let blockPath;
    if (packageProject && !editingPackageScope) {
      const entries = new Map(tree.entries(packageProject.blocks).map(entry => [entry.node.id, entry]));
      blockPath = [];
      for (let entry = entries.get(activePackageBlock); entry; entry = entries.get(entry.parent)) blockPath.unshift(entry.index);
    }
    return { layout: window.ino2ubiProfessional.inspectCodeLayout(xml, editingPackageScope, blockPath), warnings };
  }

  function commitPackage(draft, nextActive = activePackageBlock) {
    const previous = currentPackage();
    const sharedNames = shared => [...Object.keys(shared.variables), ...(shared.commonCode?.symbols || [])];
    const remaining = new Set(sharedNames(draft.shared));
    const removedSharedNames = previous ? sharedNames(previous.shared).filter(name => !remaining.has(name)) : [];
    buildPackage(draft, { removedSharedNames });
    const leaves = tree.entries(draft.blocks).filter(entry => !tree.isFolder(entry.node));
    const active = leaves.find(entry => entry.node.id === nextActive)?.node || leaves[0]?.node;
    const switchBlock = (active?.id ?? null) !== activePackageBlock;
    packageProject = draft;
    if (switchBlock) {
      activePackageBlock = null;
      selectPackageBlock(active?.id ?? null);
    } else if (active) blockName.value = active.name;
    packageEditor.refresh();
  }

  function togglePackageMode() {
    if (packageProject) leavePackageMode(singleWorkspace);
    else {
      const workspace = captureWorkspace();
      const blocks = !workspace.remote && workspace.parsedSource === workspace.source && workspace.source.trim()
        ? [{ id: 1, name: workspace.name, workspace }] : [];
      openPackageFile(parkedPackage?.project || { name: 'Мультиблок', layout: 'flat', blocks, shared: emptyWorkspace().state }, parkedPackage?.activeId);
    }
  }

  let parkedPackage = null;
  function leavePackageMode(workspace) {
    parkedPackage = { project: currentPackage(), activeId: activePackageBlock };
    packageProject = null;
    activePackageBlock = null;
    editingPackageScope = false;
    showWorkspace(workspace);
    packageEditor.refresh();
  }

  function openPackageFile(project, activeId) {
    const ids = new Set();
    function restoreNodes(nodes) {
      if (!Array.isArray(nodes)) throw new Error('Неверная структура проекта мультиблока.');
      return nodes.map(node => {
        if (!node || !Number.isSafeInteger(node.id) || ids.has(node.id) || typeof node.name !== 'string' || !node.name.trim())
          throw new Error('Неверная структура проекта мультиблока.');
        ids.add(node.id);
        if (tree.isFolder(node)) return { ...node, blocks: restoreNodes(node.blocks) };
        const ws = node.workspace;
        if (!ws || typeof ws.source !== 'string' || (ws.parsedSource !== null && typeof ws.parsedSource !== 'string') || ws.remote ||
            (ws.description != null && typeof ws.description !== 'string') ||
            (ws.eeprom != null && !['string', 'number'].includes(typeof ws.eeprom)))
          throw new Error('Повреждён скетч блока «' + node.name + '».');
        compat.validateProjectState(ws.state);
        return { ...node, workspace: { ...ws, source: normalizeSource(ws.source),
          description: ws.description ?? '',
          parsedSource: ws.parsedSource === null ? null : normalizeSource(ws.parsedSource),
          state: restoreParsedState(ws.state, ws.parsedSource) } };
      });
    }
    if (!project || typeof project.name !== 'string' || !project.name.trim()) throw new Error('Неверная структура проекта мультиблока.');
    compat.validateProjectState(project.shared);
    const restored = { ...project, blocks: restoreNodes(project.blocks) };
    buildPackage(restored);
    if (!packageProject) singleWorkspace = captureWorkspace();
    packageProject = restored;
    activePackageBlock = null;
    const leaves = tree.entries(restored.blocks).filter(entry => !tree.isFolder(entry.node));
    selectPackageBlock((leaves.find(entry => entry.node.id === activeId) || leaves[0])?.node.id ?? null);
    packageEditor.refresh();
  }

  function loadPackageSketch(data) {
    if (activePackageBlock === null) throw new Error('Сначала добавьте или откройте блок пакета.');
    const source = normalizeSource(data.code);
    assertCppSyntax(source, { loaded: true });
    if (/\bRemoteXY_CONF_PROGMEM\b/.test(source)) throw new Error('Скетч RemoteXY открывается в режиме одиночного блока.');
    const { leading_comment, draft, notices } = reconcileSketch(source, parsedSource, state);
    if (!['setup', 'loop'].every(name => draft.entry_points.includes(name))) throw new Error('Для блока нужны функции Arduino setup() и loop().');
    const ws = { ...captureWorkspace(), source, parsedSource: source, state: draft,
      description: leading_comment || '' };
    buildPackage(currentPackage(ws));
    showWorkspace(ws);
    packageEditor.refresh();
    setStatus('Загружен скетч блока «' + ws.name + '».' + (notices.length ? ' ' + notices.join(' ') : ''));
  }

  function parameterContext(code) {
    if (!remoteXYMode) return { source: code, project: state };
    const source = window.remoteXYUserSource(code, remoteXYData);
    return { source, project: state.remoteXYUser || window.parseArduinoCode(source) };
  }

  function parameterValidationOptions(project) {
    if (remoteXYMode) {
      const options = { state: project, validateDraft: userDraft => {
        options.remoteWorkspace = prepareRemoteWorkspace(captureWorkspace(), { previous: state, userDraft });
      } };
      return options;
    }
    return { state, buildOptions: professionalBuildOptions(),
      validateDraft: packageProject ? draft => buildProfessional(parsedSource, draft) : undefined };
  }

  function editSharedParameter(key, adding = false) {
    const shared = packageProject.shared;
    if (!/^[A-Za-z_]\w*$/.test(key)) throw new Error('Укажите имя C++ из букв, цифр и подчёркиваний.');
    if (adding && Object.hasOwn(shared.variables, key)) throw new Error('Параметр с таким именем уже существует.');
    const info = adding ? { type: 'int', default: '0' } : shared.variables[key];
    const professional = window.ino2ubiProfessional;
    const defaults = Object.fromEntries(professional.parameterTypes.map(type => [type, professional.validateParameterDefault(key, { type })]));
    openParameterEditor({ ...info, name: info.alias || key, scope: 'common' }, defaults, false, changes => {
      const project = currentPackage();
      if (project?.shared !== shared) throw new Error('Настройки пакета изменились. Откройте свойства заново.');
      const { name, ...properties } = changes;
      const alias = name.trim();
      if (!alias || Object.entries(shared.variables).some(([id, parameter]) => id !== key && (parameter.alias || id) === alias))
        throw new Error('Укажите свободное имя параметра.');
      const variables = { ...shared.variables, [key]: { ...info, ...properties, alias, role: 'parameter', scope: 'common' } };
      commitPackage({ ...project, shared: { ...shared, variables } });
      element('packageParameterKey').value = '';
      conditionEditor.refresh();
    }, true);
  }

  const conditionEditor = window.createConditionEditor({
    getProject: () => editingPackageScope ? packageProject.shared :
      !remoteXYMode && parsedSource && parsedSource === codeInput.value ? state : null,
    buildPreview: buildCodePreview,
    saveProject: (previous, draft) => {
      assertFragmentSyntax(draft);
      if (editingPackageScope) {
        const project = currentPackage();
        if (project.shared !== previous) throw new Error('Настройки пакета изменились.');
        const oldConditions = previous.conditions || [];
        const nextConditions = draft.conditions || [];
        const renamed = new Map();
        if (oldConditions.length === nextConditions.length) oldConditions.forEach((condition, index) => {
          const name = nextConditions[index].name;
          if (name !== condition.name) renamed.set(condition.name, name);
        });
        const binding = info => renamed.has(info.condition) ? { ...info, condition: renamed.get(info.condition) } : info;
        function rewrite(nodes) {
          return nodes.map(node => {
            if (tree.isFolder(node)) return { ...node, blocks: rewrite(node.blocks) };
            const saved = node.workspace.state;
            const changed = { ...saved, codeParts: saved.codeParts?.map(binding), defines: saved.defines.map(binding),
              variables: Object.fromEntries(Object.entries(saved.variables).map(([key, info]) => [key, binding(info)])) };
            return { ...node, workspace: { ...node.workspace, state: changed } };
          });
        }
        const blocks = renamed.size ? rewrite(project.blocks) : project.blocks;
        commitPackage({ ...project, shared: draft, blocks });
        if (renamed.size && activePackageBlock !== null)
          state = tree.entries(blocks).find(entry => entry.node.id === activePackageBlock).node.workspace.state;
        return;
      }
      const code = codeInput.value;
      if (remoteXYMode || !parsedSource || parsedSource !== code || state !== previous)
        throw new Error('Проект изменился. Откройте редактор заново после разбора скетча.');
      buildProfessional(code, draft);
      state = draft;
      setStatus('');
    },
    scopes: parameterScopes,
    setOptions: setParameterOptions,
    packageScope: () => editingPackageScope,
    inherited: () => packageProject && !editingPackageScope ? packageProject.shared : null
  });
  const packageEditor = tree.createPackageEditor({ getPackage: currentPackage, getActive: () => activePackageBlock,
    toggle: togglePackageMode, commit: (...args) => { commitPackage(...args); conditionEditor.refresh(); },
    openBlock: selectPackageBlock, emptyBlock: emptyWorkspace,
    editParameter: editSharedParameter, editGeneration: () => {
      editingPackageScope = true;
      element('packageGenerationContext').hidden = false;
      document.querySelector('[data-tab="generation"]').click();
      conditionEditor.refresh();
    } });
  function refreshGenerationContext() {
    const heading = element('packageGenerationContext');
    heading.hidden = !packageProject;
    if (!packageProject) return;
    heading.replaceChildren(editingPackageScope ? 'Общая область пакета ' : 'Область выбранного блока ');
    if (editingPackageScope) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn btn-secondary parameter-properties';
      back.textContent = 'К коду блока';
      back.onclick = () => { editingPackageScope = false; refreshGenerationContext(); conditionEditor.refresh(); };
      heading.appendChild(back);
    }
  }
  document.querySelector('[data-tab="generation"]').addEventListener('click', refreshGenerationContext);
  packageEditor.refresh();
  conditionEditor.refresh();

  btnGenerate.addEventListener('click', function () {
    try {
      btnGenerate.disabled = true;
      setStatus('Генерация Code Professional…');
      const result = buildExport(true);
      const bytes = window.ino2ubiProfessional.utf16le(result.xml.replace(/\r?\n/g, '\r\n'));
      downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), result.filename + '.ubi');
      setStatus('Файл ' + result.filename + '.ubi создан.' +
        (result.dependencies.length ? ' Проверьте локальные заголовки: ' + result.dependencies.join(', ') + '.' : '') +
        (result.warnings?.length ? '\n' + result.warnings.join('\n') + '\n' : '') +
        ' Проверьте импорт и компиляцию в FLProg.');
    } catch (e) {
      showDiagnosticFailure(e);
    } finally {
      btnGenerate.disabled = false;
    }
  });

  const syntaxActions = [btnCheckEsp32, btnParse, btnParseRemoteXY, btnGenerate, btnLoad, fileIno].filter(Boolean);
  syntaxActions.forEach(control => { control.disabled = true; });
  window.ino2ubiSyntax.initialize().then(() => {
    syntaxActions.forEach(control => { control.disabled = false; });
  });

  // Версия для расширения: PWA service worker не регистрируется.
})();
