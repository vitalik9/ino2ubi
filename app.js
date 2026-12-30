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
  const element = id => document.getElementById(id);
  const fileIno = document.getElementById('fileIno');
  const btnLoad = document.getElementById('btnLoad');
  const fileUbi = document.getElementById('fileUbi');
  const btnOpenUbi = document.getElementById('btnOpenUbi');
  const reverseProject = window.ino2ubiReverseProject;
  const btnSaveProject = document.getElementById('btnSaveProject');
  const compat = window.ino2ubiCompat;
  const diagnosticApi = window.ino2ubiDiagnostics;
  const esp32 = window.ino2ubiEsp32;
  const esp8266 = window.ino2ubiEsp8266;
  const platformDetection = window.ino2ubiPlatformDetection;
  const platformAdaptation = window.ino2ubiPlatformAdaptation;
  const btnCheckEsp32 = document.getElementById('btnCheckEsp32');
  const coreSelect = document.getElementById('coreVersion');
  const getCoreVersion = () => coreSelect.value;
  const stm32Group = document.getElementById('stm32Group');
  const getProfile = () => compat.profileForCore(getCoreVersion(), stm32Group.value);
  const coreLabel = (separator = ' ') => getProfile().board + ' Core' + separator + getCoreVersion() +
    (getProfile().controllerGroup ? ' (' + getProfile().controllerGroup + ')' : '');
  function selectTarget(settings) {
    const profile = compat.profileForWorkspace(settings);
    coreSelect.value = profile?.core || DEFAULT_ARDUINO_CORE;
    stm32Group.value = profile?.controllerGroup || DEFAULT_STM32F103_GROUP;
    element('stm32GroupLabel').hidden = getProfile().board !== 'STM32F103';
  }
  const diagnosticsEl = document.getElementById('esp32Diagnostics');
  const libraryReplacementControls = window.ino2ubiLibraryReplacementControls.create(document, {
    engine: window.ino2ubiLibraryReplacementApply,
    read: () => ({ project: snapshotProject(), profile: getProfile() }),
    restriction: replacementRestriction,
    commit: commitLibraryReplacement,
    refresh: () => showEsp32Diagnostics(runChecks(codeInput.value, state), codeInput.value),
    notify: message => setStatus(message)
  });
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
  const exportMode = document.getElementById('exportMode');
  const directBasic = () => getProfile().board === 'STM32F103' && !packageProject && !activeImport() && exportMode.value === 'basic';
  function renderDirectFormat() {
    const available = getProfile().board === 'STM32F103' && !packageProject && !activeImport();
    element('stm32ExportFormat').hidden = true;
    if (!available) exportMode.value = 'professional';
    if (available) {
      btnGenerate.textContent = 'Сгенерировать Code ' + (directBasic() ? 'Basic' : 'Professional') + ' .ubi';
      formatHelp.textContent = directBasic() ? 'Code Basic (.ubi)' : 'Code Professional (.ubi)';
    }
  }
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
  let workspaceImport;
  let workspaceExportIdentity;
  let platformReview;
  let workspaceOrigin = {};
  let workspaceAdaptation;
  let adaptationDraft;
  let quickFixDraft, quickFixUndo;
  let packageProject = null, activePackageBlock = null, singleWorkspace = null, editingPackageScope = false;
  let fullEditSession;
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

  function inferredPlatform(analysis) {
    const familyTarget = analysis.board === 'STM32F103' && !analysis.profile;
    const selected = analysis.profile || (familyTarget ? ARDUINO_PROFILES.find(profile => profile.board === 'STM32F103') : getProfile());
    const profile = compat.profileForCore(selected.core, analysis.controllerGroup ||
      (selected.board === getProfile().board ? getProfile().controllerGroup : undefined));
    return { core: profile.core, ...compat.targetGroupSettings(profile),
      ...originFromAnalysis(analysis),
      platformReview: { mode: analysis.profile ? 'auto' : familyTarget ? 'family' : 'retained', analysis } };
  }

  function originFromAnalysis(analysis) {
    return compat.sourcePlatformSettings({ sourcePlatform: analysis.board, sourceProfile: analysis.profile?.id, sourceControllerGroup: analysis.controllerGroup });
  }

  function inferSketchPlatform(source, remote) {
    const analysis = platformDetection.fromSource(source);
    if (remote && analysis.profile && analysis.profile.core !== DEFAULT_ARDUINO_CORE) {
      return inferredPlatform({ ...analysis, profile: undefined,
        detail: 'Специализированный адаптер RemoteXY поддерживает только ESP32 Core 2.0.17.' });
    }
    return inferredPlatform(analysis);
  }

  function renderPlatformReport() {
    const applicable = platformReview?.source === codeInput.value ? platformReview : undefined;
    const analysis = applicable?.analysis;
    const selected = coreLabel();
    const imported = Boolean(activeImport());
    const recognized = analysis?.board && !imported ? 'Распознана платформа ' + analysis.board + '. ' : '';
    const explanation = [analysis?.detail, analysis?.reasons?.length ?
      'Признаки — ' + analysis.reasons.join(', ') + '.' : ''].filter(Boolean).join(' ');
    let message = 'Текущий профиль — ' + selected + '.';
    if (applicable?.mode === 'saved') message = 'Профиль из сохранённого проекта — ' + selected + '.';
    else if (applicable?.mode === 'manual') message = 'Ручной выбор — ' + selected + '. ' + recognized + explanation;
    else if (applicable?.mode === 'auto') message = recognized + (getProfile().experimental || getProfile().board === 'STM32F103' ? 'Выбран профиль ' : 'Выбран поддерживаемый профиль ') + selected + '. ' + explanation;
    else if (applicable?.mode === 'family') message = recognized + 'Выбран целевой профиль ' + selected + '. ' + explanation;
    else if (applicable?.mode === 'retained') message = recognized + 'Сохранён текущий профиль ' + selected + '. ' + explanation;
    const origin = currentOrigin();
    const original = compat.profileForId(origin.sourceProfile);
    if (imported) message = 'Целевая платформа — ' + selected + '. ' +
      (applicable?.mode === 'saved' ? 'Профиль из сохранённого проекта. ' : '') + explanation;
    if (origin.sourcePlatform || imported) message = message.trimEnd() + ' Исходная платформа — ' +
      (original ? original.board + ' Core ' + original.core : origin.sourcePlatform || 'не определена') +
      (origin.sourceControllerGroup ? ' (' + origin.sourceControllerGroup + ')' : '') + '.';
    if (getProfile().board === 'STM32F103') message += ' Диагностика библиотек, API и аппаратных ресурсов STM32F103 активна.';
    if (workspaceAdaptation) {
      const applied = compat.profileForId(workspaceAdaptation.targetProfile);
      message += ' Адаптация применена для ' + applied.board + ' Core ' + applied.core + '.';
    }
    element('platformReport').textContent = message.trim();
    const findings = renderPlatformCompatibility();
    renderAdaptationControls(origin, findings);
  }

  function activePlatformAnalysis(code,project,profile,settings,view) {
    const selection=project.nativeContainerPlan?.activeGeneration;
    if (!selection) return null;
    if (selection.review?.length) return {issues:[],review:selection.review.join(' '),libraryReplacements:[]};
    const platform=window.ino2ubiPlatformCompatibility;
    if (!platform.supported(profile)) return {issues:[],review:'Для выбранного профиля нет подтверждённого анализа C++.',libraryReplacements:[]};
    const metadata=code.lastIndexOf('\n// INO2UBI_CONTAINER_REQUIRED\n');
    const activeSource=metadata<0 ? code : code.slice(0,metadata);
    view ??= platform.inspect(code,profile);
    const result=platform.analyze(code,window.parseArduinoCode(activeSource),profile,settings,view);
    const active=platformDetection.fromSource(activeSource);
    if (active.board && active.board!==profile.board) {
      result.issues.push({code:'PLATFORM-NATIVE-SELECTION',severity:'error',platformStatus:'incompatible',source:code,
        message:'Активные фрагменты рассчитаны на '+active.board+', выбран профиль '+coreLabel()+'.',
        advice:'Измените параметр генерации или выберите подходящий профиль. Текущие значения параметров сохранены.'});
    }
    const review=view.definite!==view.possible ? 'Активность ветвей препроцессора зависит от внешних определений.' :
      (active.kind==='conflict' || active.kind==='uncertain') ? active.detail : '';
    return {...result,review};
  }

  function renderPlatformCompatibility() {
    const badge = element('platformCompatibility');
    const archive = activeImport();
    badge.hidden = !archive;
    if (!archive) return [];
    const code = codeInput.value;
    const profile = getProfile();
    const platform = window.ino2ubiPlatformCompatibility;
    let review = 'Проверьте выбранный профиль и доступный C++ код блока.';
    const findings = [];
    if (platform.supported(profile) && parsedSource === code) {
      const native = window.ino2ubiNativePackage.inspect(archive);
      const settings = { multiple: allowMultipleInstances.checked,
        ...legacyLibrarySettings(state, native, activePackageBlock ?? archive.blocks[0]?.key, profile, archive) };
      const active=activePlatformAnalysis(code,state,profile,settings);
      if (active) {
        findings.push(...active.issues);
        review=active.review;
      } else {
        const sections = [...Object.values(state.commonCode || {}).map(source => ({ source })),
          ...(state.codeParts || []), ...(state.visibilityGroups || [])]
          .filter(part => typeof part.source === 'string' && part.source.trim());
        const view = platform.inspect(code, profile);
        findings.push(...platform.analyze(code, state, profile, settings, view).issues);
        let uncertainBranches = view.definite !== view.possible;
        for (const part of sections) {
          if (part.condition || (part.conditionType && part.conditionType !== 'none')) continue;
          const view = platform.inspect(part.source, profile);
          uncertainBranches ||= view.definite !== view.possible;
          findings.push(...platform.analyze(part.source, null, profile, settings, view).issues);
        }
        review = state.activeGenerationReview?.[0] || reverseProject.reconstructionIssues(code)[0] ||
          (sections.some(part => part.condition || (part.conditionType && part.conditionType !== 'none')) ?
            'Проверьте секции с нативными условиями для выбранного контроллера.' :
            uncertainBranches ? 'Активность отдельных ветвей зависит от внешних определений.' :
            !code.trim() && !sections.length ? 'У блока нет доступного для проверки C++ кода.' : '');
      }
    }
    const states = [
      ['incompatible', 'Подтверждённая несовместимость'],
      ['adapt', 'Требуется адаптация'],
      ['review', 'Требуется дополнительная проверка'],
      ['clear', state.nativeContainerPlan?.activeGeneration ? 'Платформа совместима. Адаптация кода не требуется' : 'Несовместимых конструкций не обнаружено']
    ];
    const [status, label] = states.find(([key]) => key === 'clear' || (key === 'review' && review) ||
      findings.some(issue => issue.platformStatus === key));
    const reason = findings.find(issue => issue.platformStatus === status)?.message || (status === 'review' ? review : '');
    badge.dataset.status = status;
    badge.textContent = label + (reason ? ' · ' + reason : '');
    return findings;
  }

  function analyzeEditorPlatform(source) {
    if (platformReview?.source === source) return;
    if (workspaceAdaptation || activeImport()) {
      platformReview = { mode: 'manual', source };
      renderPlatformReport();
      return;
    }
    const inferred = inferSketchPlatform(source, !activeImport() && hasRemoteXY(source));
    workspaceOrigin = compat.sourcePlatformSettings(inferred);
    selectTarget(inferred);
    btnCheckEsp32.textContent = 'Проверить ' + getProfile().board;
    platformReview = { ...inferred.platformReview, source };
    renderPlatformReport();
  }

  function currentOrigin() {
    return activeImport() || workspaceAdaptation || platformReview?.source === codeInput.value ? workspaceOrigin : {};
  }

  function otherEsp32Profile(target) {
    return ARDUINO_PROFILES.find(profile => profile.board === 'ESP32' && profile.id !== target.id);
  }

  function renderAdaptationControls(origin, findings = []) {
    const target = getProfile(), source = codeInput.value;
    const candidate = !state.nativeContainerPlan?.activeGeneration && origin.sourcePlatform && origin.sourcePlatform !== 'STM32F103' && target.board !== 'STM32F103' &&
      (origin.sourcePlatform !== target.board || origin.sourcePlatform === 'ESP32' && origin.sourceProfile !== target.id) &&
      source.trim() && (!packageProject || activePackageBlock !== null);
    let available = false;
    if (candidate && !workspaceAdaptation) {
      const workspace = captureWorkspace();
      if (!activeImport()) findings = window.ino2ubiPlatformCompatibility.analyze(source,null,target,workspace).issues;
      const confirmed = findings.some(issue => /^(?:PLATFORM-|ESP8266-)/.test(issue.code) &&
        (issue.platformStatus === 'incompatible' || issue.platformStatus === 'adapt') && issue.severity !== 'info');
      const unknownCore = origin.sourcePlatform === 'ESP32' && target.board === 'ESP32' && !origin.sourceProfile;
      available = confirmed;
      // An eligible standalone sketch may have a verified edit only after
      // the user identifies its source Core. Probe without storing that Core
      // or enabling Apply in the preview before the explicit choice.
      const alternative = unknownCore && coreAdaptationAllowed(workspace) ? otherEsp32Profile(target) : undefined;
      if (!available && (!unknownCore || alternative)) {
        const candidateWorkspace = alternative ? { ...workspace, sourceProfile: alternative.id } : workspace;
        try { available = adaptationPlan(candidateWorkspace,target).edits.length > 0; }
        catch (_) { /* No confirmed adaptation is available. */ }
      }
    }
    element('btnAdaptCode').hidden = !available || Boolean(workspaceAdaptation);
    element('btnUndoAdaptation').hidden = !workspaceAdaptation;
    const remaining = workspaceAdaptation?.remaining || [];
    element('adaptationRemaining').hidden = !remaining.length;
    fillAdaptationList('adaptationRemainingList', remaining.map(formatAdaptationIssue));
  }

  function formatAdaptationIssue(issue) {
    return (issue.section ? issue.section + ' · ' : '') + 'Строка ' + issue.line + ' — ' + issue.message;
  }

  function fillAdaptationList(id, messages) {
    const list = element(id);
    list.replaceChildren();
    for (const message of messages) {
      const item = document.createElement('li');
      item.textContent = message;
      list.appendChild(item);
    }
  }

  function closeAdaptationPreview(focus = false) {
    adaptationDraft = undefined;
    element('adaptationPreview').hidden = true;
    if (focus) element('btnAdaptCode').focus();
  }

  function coreAdaptationAllowed(workspace) {
    const project = workspace.state;
    if (activeImport() || packageProject || workspace.reverseImport || workspace.remote ||
        workspace.parsedSource !== workspace.source || project.codeParts?.length || project.visibilityGroups?.length || project.nativeMainFragments?.length || project.nativeOutputBindings?.length || project.nativeContainerPlan ||
        Object.values(project.commonCode || {}).some(value => typeof value === 'string' && value.trim())) return false;
    const baseline = window.parseArduinoCode(workspace.source).functions;
    return Object.entries(project.functions).every(([name, fn]) => baseline[name]?.body === fn.body);
  }

  function adaptationPlan(workspace, target) {
    const origin = { board: workspace.sourcePlatform, id: workspace.sourceProfile };
    if (workspace.remote || hasRemoteXY(workspace.source)) {
      return { source: workspace.source, output: workspace.source, edits: [],
        diagnostics: [{ line: 1, kind: 'manual', message: 'Код специализированного адаптера RemoteXY требует ручной работы.' }] };
    }
    const sameBoard = origin.board === 'ESP32' && target.board === 'ESP32';
    if (sameBoard && !coreAdaptationAllowed(workspace)) return {
      source: workspace.source, output: workspace.source, edits: [],
      diagnostics: [{ line: 1, kind: 'manual', message: 'Автоматическая адаптация недоступна: защищённый блок, связанный пакет, отдельные секции генерации или неразобранный/изменённый код. Используйте диагностику активной генерации и ручную адаптацию.' }]
    };
    const result = platformAdaptation.plan(workspace.source, origin, target);
    if (sameBoard) return result;
    function inspectFragment(source, section) {
      if (typeof source !== 'string' || !source.trim()) return;
      const fragment = platformAdaptation.plan(source, origin, target);
      for (const issue of fragment.diagnostics) result.diagnostics.push({ ...issue, section });
      for (const edit of fragment.edits) result.diagnostics.push({ line: edit.line, kind: 'manual', section,
        message: 'В настройках генерации проверьте замену ' + edit.before + ' → ' + edit.after + ' вручную.' });
    }
    function inspectState(project, label = '') {
      for (const [section, source] of Object.entries(project.commonCode || {})) inspectFragment(source, label + 'Общий код ' + section);
      for (const part of [...(project.codeParts || []), ...(project.visibilityGroups || [])])
        inspectFragment(part.source, label + 'Фрагмент «' + part.name + '»');
    }
    inspectState(workspace.state);
    if (packageProject) inspectState(packageProject.shared, 'Пакет · ');
    if (workspace.parsedSource !== null) {
      const baseline = window.parseArduinoCode(workspace.parsedSource).functions;
      for (const [name, fn] of Object.entries(workspace.state.functions)) {
        if (baseline[name]?.body !== fn.body) inspectFragment(fn.body, 'Функция «' + name + '» в редакторе');
      }
    }
    return result;
  }

  function restoreAdaptation(value) {
    if (value === undefined) return undefined;
    const before = value?.before;
    const target = compat.profileForId(value?.targetProfile);
    const origin = compat.sourcePlatformSettings(before);
    const migrationOrigin = { board: origin.sourcePlatform, id: origin.sourceProfile || value?.sourceProfile };
    if (value?.sourceProfile !== undefined && (origin.sourceProfile || !platformAdaptation.coreTransition(migrationOrigin, target)))
      throw new Error('Повреждён исходный профиль адаптации.');
    if (!target || !origin.sourcePlatform || (origin.sourcePlatform === target.board && !platformAdaptation.coreTransition(migrationOrigin, target)) ||
        !before || typeof before.source !== 'string' || (before.parsedSource !== null && typeof before.parsedSource !== 'string') ||
        before.core !== target.core || typeof before.name !== 'string' || typeof before.description !== 'string' ||
        typeof before.en !== 'boolean' || typeof before.multiple !== 'boolean' ||
        !Array.isArray(value.remaining) || value.remaining.some(item => !item || !Number.isSafeInteger(item.line) ||
          item.line < 1 || typeof item.message !== 'string' || (item.section !== undefined && typeof item.section !== 'string'))) {
      throw new Error('Повреждён снимок кода до адаптации.');
    }
    compat.validateProjectState(before.state);
    return { targetProfile: target.id, ...(value.sourceProfile && { sourceProfile: value.sourceProfile }), before: { source: normalizeSource(before.source),
      parsedSource: before.parsedSource === null ? null : normalizeSource(before.parsedSource),
      name: before.name, description: before.description, core: before.core, en: before.en, multiple: before.multiple,
      eeprom: String(before.eeprom ?? '0'), bidirectional: before.bidirectional ?? true, ...origin,
      state: restoreParsedState(before.state, before.parsedSource) }, remaining: value.remaining };
  }

  function showAdaptationPreview(explicitSource) {
    if (element('btnAdaptCode').hidden) return;
    try {
      const workspace = captureWorkspace(), target = getProfile();
      const sourceChoice = element('adaptationSourceCore');
      const unknownCore = workspace.sourcePlatform === 'ESP32' && target.board === 'ESP32' && !workspace.sourceProfile;
      const other = otherEsp32Profile(target);
      element('adaptationSourceChoice').hidden = !unknownCore || !coreAdaptationAllowed(workspace);
      sourceChoice.replaceChildren(new Option('Не определён', ''), new Option(other?.core || '', other?.id || ''));
      sourceChoice.value = unknownCore && explicitSource === other?.id ? explicitSource : '';
      if (sourceChoice.value) workspace.sourceProfile = sourceChoice.value;
      const plan = adaptationPlan(workspace, target);
      adaptationDraft = { plan, target, packageProject, activePackageBlock, context: quickFixContext(), explicitSource: sourceChoice.value };
      const origin = compat.profileForId(workspace.sourceProfile);
      element('adaptationDirection').textContent = (origin ? origin.board + ' Core ' + origin.core : workspace.sourcePlatform) +
        ' → ' + target.board + ' Core ' + target.core;
      fillAdaptationList('adaptationChanges', plan.edits.length ? [] : ['Подтверждённых замен нет.']);
      for (const edit of plan.edits) {
        const item = document.createElement('li');
        const jump = document.createElement('button');
        jump.type = 'button'; jump.className = 'diagnostic-line';
        jump.textContent = 'Строка ' + edit.line + ' — к замене';
        jump.addEventListener('click', () => {
          if (codeInput.value !== plan.source) return;
          closeAdaptationPreview();
          window.ino2ubiEditorUI.reveal(edit.start, edit.end);
        });
        const before = document.createElement('code'), after = document.createElement('code');
        before.className = 'diff-old'; before.textContent = edit.before;
        after.className = 'diff-new'; after.textContent = edit.after;
        item.append(jump, document.createTextNode(' — '), before, document.createTextNode(' → '), after,
          document.createTextNode('. ' + edit.reason));
        element('adaptationChanges').appendChild(item);
      }
      fillAdaptationList('adaptationIssues', []);
      for (const issue of plan.diagnostics) {
        const item = document.createElement('li');
        if (!issue.section && Number.isInteger(issue.offset)) {
          const jump = document.createElement('button');
          jump.type = 'button'; jump.className = 'diagnostic-line';
          jump.textContent = 'Строка ' + issue.line;
          jump.title = 'Перейти к месту диагностики. Автоматическая замена не подтверждена.';
          jump.addEventListener('click', () => {
            if (codeInput.value !== plan.source) return;
            closeAdaptationPreview();
            const editor = window.ino2ubiEditorUI;
            editor.reveal(...editor.diagnosticRange(plan.source, issue.offset));
          });
          item.append(jump, document.createTextNode(' — ' + issue.message));
        } else item.textContent = formatAdaptationIssue(issue);
        element('adaptationIssues').appendChild(item);
      }
      element('adaptationStatus').hidden = true;
      element('btnApplyAdaptation').disabled = !plan.edits.length;
      element('adaptationPreview').hidden = false;
      element('btnCancelAdaptation').focus();
    } catch (error) { setStatus('Ошибка предпросмотра адаптации. ' + error.message, true); }
  }
  element('btnAdaptCode').addEventListener('click', () => showAdaptationPreview());
  element('adaptationSourceCore').addEventListener('change', event => showAdaptationPreview(event.target.value));
  element('btnCancelAdaptation').addEventListener('click', () => closeAdaptationPreview(true));
  element('adaptationPreview').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeAdaptationPreview(true); }
  });
  element('btnApplyAdaptation').addEventListener('click', () => {
    const pending = adaptationDraft;
    if (!pending?.plan.edits.length) return;
    try {
      if (pending.plan.source !== codeInput.value || pending.target !== getProfile() ||
          pending.packageProject !== packageProject || pending.activePackageBlock !== activePackageBlock || !quickFixCurrent(pending.context)) {
        throw new Error('Код, цель или выбранный блок изменились. Откройте предпросмотр заново.');
      }
      const { platformReview: priorReview, reverseImport, targetProfile, ...before } = captureWorkspace();
      if (before.sourcePlatform === pending.target.board && !coreAdaptationAllowed(before))
        throw new Error('Автоматическая адаптация текущего проекта заблокирована.');
      const source = pending.plan.output;
      assertCppSyntax(source);
      const restored = reconcileSketch(source, before.parsedSource, before.state);
      if (restored.notices.length) throw new Error(restored.notices.join(' '));
      const draft = restored.draft;
      if (before.parsedSource !== null) {
        const baseline = window.parseArduinoCode(before.parsedSource).functions;
        for (const [name, fn] of Object.entries(before.state.functions)) {
          if (baseline[name]?.body === fn.body) continue;
          if (!Object.hasOwn(draft.functions, name)) throw new Error('Не удалось сохранить правки функции «' + name + '».');
          draft.functions[name].body = fn.body;
        }
      }
      const { remote, remoteData, remotePreview, ...snapshot } = before;
      const adaptation = { targetProfile: pending.target.id, ...(pending.explicitSource && { sourceProfile: pending.explicitSource }), before: JSON.parse(JSON.stringify(snapshot)),
        remaining: pending.plan.diagnostics.filter(issue => issue.kind === 'manual') };
      const workspace = { ...before, ...(pending.explicitSource && { sourceProfile: pending.explicitSource }), source, parsedSource: source, state: draft, adaptation, reverseImport,
        platformReview: { mode: 'manual' } };
      const checks = runChecks(source, draft, workspace);
      if (before.sourcePlatform === pending.target.board) assertNoNewCoreErrors(before, checks);
      showWorkspace(workspace);
      if (packageProject) packageEditor.refresh();
      showEsp32Diagnostics(checks, source);
      element('adaptationRemaining').open = adaptation.remaining.length > 0;
      codeInput.focus();
      setStatus('Применено замен — ' + pending.plan.edits.length + '. Ручных проверок — ' + adaptation.remaining.length + '.', checks.errors.length > 0);
    } catch (error) {
      const status = element('adaptationStatus');
      status.hidden = false;
      setStatus(error.message, true, status);
    }
  });
  element('btnUndoAdaptation').addEventListener('click', () => {
    if (!workspaceAdaptation) return;
    showWorkspace({ ...workspaceAdaptation.before, reverseImport: workspaceImport, platformReview: { mode: 'manual' } });
    if (packageProject) packageEditor.refresh();
    codeInput.focus();
    setStatus('Код и настройки до адаптации восстановлены.');
  });

  // All checks are run on «Парсить код», manual check and before export.
  function runChecks(code, parsed, settings = captureWorkspace()) {
    const profile = compat.profileForWorkspace(settings);
    const platform = window.ino2ubiPlatformCompatibility;
    const archive = activeImport();
    const view = platform.supported(profile) ? platform.inspect(code, profile) : null;
    const native = view || archive?.nestedProjection ? window.ino2ubiNativePackage.inspect(archive) : null;
    const blockId = activePackageBlock ?? archive?.blocks[0]?.key;
    const librarySettings=view || parsed.nativeContainerPlan?.activeGeneration ? legacyLibrarySettings(parsed,native,blockId,profile,archive) : {};
    if (parsed.nativeContainerPlan?.activeGeneration) {
      const fresh=window.parseArduinoCode(code);
      if (JSON.stringify(fresh.nativeContainerPlan)!==JSON.stringify(parsed.nativeContainerPlan))
        throw new Error('Активный INO не соответствует нативным метаданным.');
      // The derived sketch is compiled as a whole. Ordinary INO conversion
      // restrictions do not apply to a native graph that retains all sections.
      const analysis=activePlatformAnalysis(code,parsed,profile,{...settings,...librarySettings},view);
      const issues=[...analysis.issues,...nativeLibraryWarnings(archive)];
      if (analysis.review) issues.push({code:'PLATFORM-REVIEW',severity:'warning',message:analysis.review,source:code});
      return {...analysis,issues,errors:issues.filter(issue=>issue.severity==='error').map(issue=>issue.message)};
    }
    const nativeContacts = archive?.nestedProjection && native?.mode === 'professional' && native.baseline ?
      tree.entries(native.baseline.blocks).find(({ node }) => node.id === blockId)?.node.workspace.state.variables : undefined;
    const converter = compat.validateConverterInput(code, parsed, settings.en, settings.multiple,
      { checkFlow: false, allowExistingEnableContact: Boolean(archive && parsed.importEnableContact), nativeContacts,
        nativeOutputArchive: Boolean(archive?.nativeOutputProjection), reconstructionArchive: Boolean(archive),
        board: profile.board.toLowerCase(), runtimeSource: view?.definite ?? code });
    if (view) {
      const checks = platform.analyze(code, parsed, profile, { ...settings,
        dependencyScopeComplete: completeDependencyScope(parsed),
        ...librarySettings }, view);
      return { ...converter, ...checks, issues: [...checks.issues, ...nativeLibraryWarnings(archive)],
        warnings: [...new Set([...(checks.warnings || []), ...converter.warnings.filter(message =>
          /\[(?:INO-RECONSTRUCTION-INCOMPLETE|MULTI-RESOURCE)\]/.test(message))])],
        errors: [...new Set([...converter.errors,
        ...checks.issues.filter(issue => issue.severity === 'error').map(issue => issue.message)])] };
    }
    const board = profile === esp8266.target ? esp8266.check(code, parsed, settings) : esp32.checkEsp32Core(code, parsed, profile.core);
    const api = window.ino2ubiFlprogApiAudit ? window.ino2ubiFlprogApiAudit.analyze(code, profile) : {errors:[],warnings:[],infos:[]};
    const headers = window.ino2ubiLibraryAudit ?
      window.ino2ubiLibraryAudit.analyze(parsed.global_includes || [], { targetProfile: profile.id }) : {warnings:[],infos:[]};
    return {
      errors: [...new Set([...converter.errors, ...board.errors, ...api.errors])],
      warnings: [...new Set([...converter.warnings, ...board.warnings, ...api.warnings, ...headers.warnings])],
      infos: [...new Set([...(api.infos || []), ...(headers.infos || [])])]
    };
  }

  function assertNoNewCoreErrors(before, checks) {
    const normalize = message => message.replace(/строка\s+\d+/gi, 'строка');
    const prior = new Set(runChecks(before.source, before.state, before).errors.map(normalize));
    const added = checks.errors.find(message => !prior.has(normalize(message)));
    if (added) throw new Error('После адаптации возникла новая ошибка: ' + added);
  }

  function hasRemoteXY(source) {
    return /\bRemoteXY_CONF_PROGMEM\b/.test(maskNonCode(source));
  }

  function activeImport() {
    return packageProject?.reverseImport ?? workspaceImport;
  }

  const importCodeView = element('importCodeView');
  const importCodeViewButtons = [
    [element('btnCodeReconstruction'), 'reconstruction'],
    [element('btnCodeGeneration'), 'generation'],
    [element('btnCodeNative'), 'native']
  ];
  function syncImportCodeViewButtons() {
    for (const [button, mode] of importCodeViewButtons) {
      const active = importCodeView.value === mode;
      button.classList.toggle('btn-accent', active);
      button.classList.toggle('btn-secondary', !active);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  for (const [button, mode] of importCodeViewButtons) {
    button.addEventListener('click', () => {
      importCodeView.value = mode;
      if (mode === 'generation') element('generationPreviewSettings').open = true;
      renderImportCodeView();
    });
  }
  const nativeCodeView = element('nativeCodeView');
  const generationCodeView = element('generationCodeView');
  let viewedGenerationText = '', previousConditional = false, viewedGenerationBlock;
  const copyReconstructedCode = element('btnCopyReconstructedCode');
  const copyNativeCode = element('btnCopyNativeCode');
  const codeCopyStatus = element('codeCopyStatus');
  const codeCopyFallback = element('codeCopyFallback');
  let viewedArchive, viewedBlock, viewedPackageScope, viewedNativeText = '';
  function clearCodeCopyFeedback() {
    codeCopyStatus.textContent = '';
    codeCopyFallback.hidden = true;
    codeCopyFallback.textContent = '';
  }
  function renderImportCodeView(native, archive = activeImport()) {
    const changedArchive = archive !== viewedArchive;
    if (changedArchive) {
      importCodeView.value = 'reconstruction';
      viewedArchive = archive;
      viewedBlock = viewedPackageScope = undefined;
      viewedNativeText = '';
      nativeCodeView.replaceChildren();
      viewedGenerationText = '';
      viewedGenerationBlock = undefined;
      element('generationPreviewParameters').replaceChildren();
      element('generationPreviewCode').replaceChildren();
      element('generationPreviewIssues').querySelector('ul').replaceChildren();
      element('generationPreviewIssues').hidden = true;
      element('generationPreviewSettings').open = false;
      element('generationPreviewSettings').hidden = true;
      element('generationPreviewInputStatus').textContent = '';
      element('btnResetGenerationPreview').onclick = null;
      element('generationPreviewVisibility').hidden = true;
      element('generationPreviewVisibility').querySelector('ul').replaceChildren();
      element('generationPreviewStatus').textContent = '';
      clearCodeCopyFeedback();
    }
    const key = activePackageBlock ?? archive?.blocks[0]?.key;
    const result = archive && (native ?? window.ino2ubiNativePackage.inspect(archive)).result;
    const conditional = !editingPackageScope && result && reverseProject.generationPreviewAvailable(result, key, true);
    element('btnCodeGeneration').hidden = !conditional;
    if (!conditional && importCodeView.value === 'generation') importCodeView.value = 'reconstruction';
    if (conditional && (changedArchive || (!previousConditional && importCodeView.value === 'reconstruction')) &&
        archive.structuralCodeProjection && !state.nativeContainerPlan?.activeGeneration && !archive.nativeFragmentEdits?.length)
      importCodeView.value = 'generation';
    previousConditional = Boolean(conditional);
    syncImportCodeViewButtons();
    const showNative = Boolean(archive) && importCodeView.value === 'native';
    const showGeneration = Boolean(conditional) && importCodeView.value === 'generation';
    const wasNative = !nativeCodeView.hidden;
    if (wasNative !== showNative || !generationCodeView.hidden !== showGeneration) clearCodeCopyFeedback();
    element('importCodeViewTools').hidden = !archive;
    element('editorTools').hidden = element('editorFrame').hidden = showNative || showGeneration;
    nativeCodeView.hidden = !showNative;
    generationCodeView.hidden = !showGeneration;
    copyReconstructedCode.hidden = showNative;
    copyNativeCode.hidden = !showNative;
    if (showGeneration) {
      if (viewedGenerationBlock !== key) element('generationPreviewSettings').open = true;
      viewedGenerationBlock = key;
      renderGenerationPreview(result, key, archive);
      return;
    }
    viewedGenerationText = '';
    if (!showNative) {
      const reasons = archive ? reverseProject.reconstructionIssues(codeInput.value) : [];
      if (reasons.length) codeCopyStatus.textContent = 'Реконструкция INO неполная: ' + reasons.join(' ');
      return;
    }
    if (key === viewedBlock && editingPackageScope === viewedPackageScope) return;
    clearCodeCopyFeedback();
    const layout = reverseProject.nativeLayout(result, undefined, editingPackageScope,
      { original:true, blockKey:key, fragmentEdits:archive.nativeFragmentEdits });
    viewedNativeText = window.ino2ubiEditorUI.renderNativeCode(nativeCodeView, layout, editingPackageScope);
    copyNativeCode.disabled = !viewedNativeText;
    viewedBlock = key;
    viewedPackageScope = editingPackageScope;
  }
  function completeGenerationContext(inspection, key, workspace, project, archive) {
    const baseline = inspection.baseline && tree.entries(inspection.baseline.blocks).find(({node})=>node.id===key)?.node.workspace;
    // Only unchanged native code can be projected from the original native tokens.
    if (baseline?.state.nativeContainerPlan?.activeGeneration && workspace.state.nativeContainerPlan?.activeGeneration &&
        workspace.parsedSource===workspace.source && !archive.nativeFragmentEdits?.length && !archive.physicalPinEdits?.length &&
        !archive.specialArrayEdits?.length) return true;
    return Boolean(baseline && workspace.source === baseline.source && workspace.en === baseline.en &&
      workspace.multiple === baseline.multiple && ['variables','functions','conditions','commonCode','codeParts','nativeMainFragments','nativeOutputBindings'].every(field=>
        JSON.stringify(workspace.state[field]) === JSON.stringify(baseline.state[field])) &&
      (!project || JSON.stringify(project.shared) === JSON.stringify(inspection.baseline.shared)) &&
      !archive.nativeFragmentEdits?.length && !archive.physicalPinEdits?.length && !archive.specialArrayEdits?.length);
  }

  function refreshActiveNativeWorkspace(archive,key) {
    if (!archive?.activeNativeProjection || parsedSource!==codeInput.value || !state.nativeContainerPlan?.activeGeneration ||
        archive.nativeFragmentEdits?.length || archive.physicalPinEdits?.length || archive.specialArrayEdits?.length) return false;
    const native=window.ino2ubiNativePackage.inspect(archive);
    const projection=reverseProject.projectActiveContainer(native.result,key,captureWorkspace(),
      reverseProject.archiveGenerationConfig(archive,key),getProfile().board);
    if (!projection?.workspace) return false;
    codeInput.value=parsedSource=projection.workspace.source;
    state=projection.workspace.state;
    if (platformReview) platformReview={...platformReview,source:parsedSource};
    window.ino2ubiEditorUI?.refresh(true);
    renderVariables();
    renderFunctions();
    renderPlatformReport();
    return true;
  }
  function renderGenerationPreview(result, key, archive) {
    const configuration = Object.fromEntries((archive.generationPreviewConfig || [])
      .filter(entry => entry.blockKey === key).map(entry => [entry.parameterKey, entry.value]));
    const workspace = captureWorkspace();
    const inspection = window.ino2ubiNativePackage.inspect(archive);
    const completeContext = completeGenerationContext(inspection, key, workspace, packageProject, archive);
    const preview = reverseProject.generationPreview(result, key, workspace, configuration, getProfile().board,
      archive.physicalPinProjection === true, completeContext, archive.nativeUuidProjection === true, archive.nativeOutputProjection === true,
      archive.nativeStringProjection === true, archive.nativeOutputRoundtrip === true) ??
      {source:workspace.source,parameters:[],active:[],inactive:[],unresolved:[],diagnostics:[],visibility:[]};
    const parameters = element('generationPreviewParameters');
    const parameterScroll = parameters.scrollTop;
    const settings = element('generationPreviewSettings');
    const feedback = element('generationPreviewInputStatus');
    const reset = element('btnResetGenerationPreview');
    const issues = element('generationPreviewIssues');
    const list = issues.querySelector('ul');
    parameters.replaceChildren();
    list.replaceChildren();
    feedback.textContent = '';
    settings.hidden = !preview.parameters.length;
    reset.disabled = !preview.parameters.length;
    reset.onclick = () => {
      archive.generationPreviewConfig = (archive.generationPreviewConfig || []).filter(entry=>entry.blockKey!==key);
      if (refreshActiveNativeWorkspace(archive,key)) btnCheckEsp32.click();
      renderGenerationPreview(result,key,archive);
    };
    const block = result.blocks.find(item => item.key === key);
    const canSaveStringDefault = completeContext && inspection.mode==='professional' && result.blocks.length===1 &&
      !block?.settings.isReadOnly && !result.tree.shared?.settings.isReadOnly && packageProject;
    for (const parameter of preview.parameters) {
      const label = document.createElement('label');
      label.className = 'form-row';
      label.textContent = parameter.name + ' ';
      const input = document.createElement(parameter.choices.length ? 'select' : 'input');
      input.dataset.parameterKey = String(parameter.key);
      if (parameter.choices.length) {
        if (parameter.value === undefined) input.add(new Option('Не определено', ''));
        for (const choice of parameter.choices) {
          const value=String(choice.value), text=choice.label && choice.label!==value ? choice.label+' ('+value+')' : value;
          const option=new Option(text,value);
          option.disabled=!reverseProject.generationPreviewValueValid(parameter,choice.value);
          input.add(option);
        }
      }
      input.value = parameter.displayValue === undefined ? '' : String(parameter.displayValue);
      const visibility = preview.visibility.find(item => item.key === parameter.key);
      input.disabled = !parameter.editable;
      if (input.disabled) label.title = 'Форма или тип значения не поддерживает безопасное изменение в предпросмотре';
      if (visibility && visibility.active !== true) {
        input.disabled = true;
        label.title = visibility.active === false ? 'Параметр скрыт выбранным условием' : 'Видимость параметра не определена';
      }
      input.addEventListener('change', () => {
        if (input.disabled) return;
        if (!reverseProject.generationPreviewValueValid(parameter,input.value)) {
          input.setAttribute('aria-invalid','true');
          feedback.textContent = '«'+parameter.name+'»: недопустимое значение. Предыдущая конфигурация сохранена.';
          return;
        }
        archive.generationPreviewConfig = [...(archive.generationPreviewConfig || []).filter(entry =>
          entry.blockKey !== key || entry.parameterKey !== parameter.key),
          { blockKey:key, parameterKey:parameter.key, value:input.value }];
        if (refreshActiveNativeWorkspace(archive,key)) btnCheckEsp32.click();
        renderGenerationPreview(result, key, archive);
      });
      label.append(input);
      const hint=document.createElement('small');
      const bounds=[parameter.minimumValue===undefined?'':'от '+parameter.minimumValue,
        parameter.maximumValue===undefined?'':'до '+parameter.maximumValue].filter(Boolean).join(' ');
      hint.textContent=[parameter.type?.replace(/DataType$/,'') || 'Тип не определён',bounds,
        parameter.type==='CharDataType' && !parameter.choices.length ? 'один символ ASCII' : '',
        input.disabled ? label.title : ''].filter(Boolean).join(' · ');
      label.append(hint);
      if (canSaveStringDefault && parameter.nativeStringLiteral && parameter.type === 'StringDataType' &&
          parameter.formKnown && !parameter.choices.length) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Сохранить как значение по умолчанию';
        button.disabled = input.disabled || parameter.value === undefined;
        button.addEventListener('click', () => {
          try {
            const edited = window.ino2ubiNativePackage.editStringDefault(currentPackage(), key, parameter.key, input.value);
            openPackageFile(edited, key, {saved:true});
            importCodeView.value = 'generation';
            renderImportCodeView();
          } catch (error) {
            window.alert(error.message);
          }
        });
        label.append(button);
      }
      parameters.append(label);
    }
    parameters.scrollTop = parameterScroll;
    const diagnostics = [...preview.diagnostics];
    if (!completeContext) diagnostics.push('Расширенная реконструкция требует однозначного соответствия исходному графу. Текущие правки сохранены в редакторе.');
    if (archive.nativeFragmentEdits?.some(edit => edit.blockId === block?.sixxId) || workspace.source !== workspace.parsedSource) {
      diagnostics.push('Для текущих правок нет проверенной привязки к предпросмотру. Используйте редактор или нативный код.');
      preview.unresolved.push(...preview.active, ...preview.inactive);
      preview.active.length = preview.inactive.length = 0;
      preview.source = workspace.source;
      preview.outputBindings = workspace.state.nativeOutputBindings || [];
    }
    if (issues.hidden && diagnostics.length) issues.open = true;
    issues.hidden = !diagnostics.length;
    for (const message of diagnostics) {
      const li = document.createElement('li');
      li.textContent = message;
      list.append(li);
    }
    const selection=workspace.state.nativeContainerPlan?.activeGeneration;
    element('generationPreviewStatus').textContent = `Активные: ${selection?.active.length ?? preview.active.length}. Неактивные: ${selection?.inactive.length ?? preview.inactive.length}. Не разрешены: ${selection?.unresolved.length ?? preview.unresolved.length}.` +
      (diagnostics.length ? ' Реконструкция неполная.' : '');
    const hidden = preview.visibility.filter(item => item.active === false).length;
    const unknown = preview.visibility.filter(item => item.active === undefined).length;
    const visibleDetails=element('generationPreviewVisibility');
    visibleDetails.hidden=!preview.visibility.length;
    const visibilityList=visibleDetails.querySelector('ul');
    visibilityList.replaceChildren();
    for (const item of preview.visibility) {
      const li=document.createElement('li');
      li.textContent=item.name+' — '+(item.active===true ? 'видим' : item.active===false ? 'скрыт' : 'не определено');
      visibilityList.append(li);
    }
    if (preview.visibility.length) element('generationPreviewStatus').textContent +=
      ` Скрытых контактов и параметров: ${hidden}. Видимость не определена: ${unknown}.`;
    if (preview.outputBindings?.length) element('generationPreviewStatus').textContent +=
      ` Выходы по выражению: ${preview.outputBindings.filter(item=>item.status==='active').length} активных, ` +
      `${preview.outputBindings.filter(item=>['conditional','inactive'].includes(item.status)).length} отложенных или скрытых, ` +
      `${preview.outputBindings.filter(item=>item.status==='unresolved').length} неразрешённых.`;
    if (preview.projected) element('generationPreviewStatus').textContent +=
      ` Фрагментов в INO: ${preview.projected.length}. Неразрешённых ссылок SIXX: ${preview.references.filter(entry=>entry.reason && entry.active !== false).length}.`;
    viewedGenerationText = preview.source;
    window.ino2ubiEditorUI.renderNativeCode(element('generationPreviewCode'), {instance:{declare:[{
      name:'Реконструкция INO',text:preview.source,position:'neitral',conditionType:'none',tags:[]
    }]}}, false);
  }
  importCodeView.addEventListener('change', () => renderImportCodeView());
  copyReconstructedCode.addEventListener('click', () => {
    const generation = importCodeView.value === 'generation';
    const text = generation ? viewedGenerationText : codeInput.value;
    if (!activeImport() || !text || copyReconstructedCode.hidden) return;
    clearCodeCopyFeedback();
    const editor = window.ino2ubiEditorUI;
    editor.copyCode(text, codeCopyStatus, () => {
      if (!activeImport() || copyReconstructedCode.hidden) return false;
      if (generation) return viewedGenerationText === text && editor.selectCodeText(element('generationPreviewCode').querySelector('code'));
      if (codeInput.value !== text) return false;
      editor.reveal(0, text.length);
      return true;
    }, reverseProject.reconstructionIssues(text).length ? 'Скопирован неполный INO. Причины указаны в коде.' : 'INO скопирован.');
  });
  copyNativeCode.addEventListener('click', async () => {
    const text = viewedNativeText;
    if (copyNativeCode.hidden || !text) return;
    clearCodeCopyFeedback();
    const editor = window.ino2ubiEditorUI;
    const copied = await editor.copyCode(text, codeCopyStatus, () => {
      if (copyNativeCode.hidden || viewedNativeText !== text) return false;
      codeCopyFallback.textContent = text;
      codeCopyFallback.hidden = false;
      codeCopyFallback.focus();
      return editor.selectCodeText(codeCopyFallback);
    }, 'Нативный код скопирован.');
    if (copied && !codeCopyFallback.hidden && codeCopyFallback.textContent === text) {
      codeCopyFallback.hidden = true;
      copyNativeCode.focus();
    }
  });

  const pinForm = element('physicalPinForm');
  let editingPhysicalPin;

  function openPhysicalPinEditor(pin) {
    closeSpecialArrayEditor();
    editingPhysicalPin = pin;
    element('physicalPinName').value = pin?.name || '';
    element('physicalPinBinding').value = pin?.binding || '';
    const imported = Boolean(activeImport());
    element('physicalPinBindingField').hidden = imported || Boolean(pin);
    element('physicalPinHint').textContent = imported ?
      (pin ? 'Меняется название. Условия, фильтры и ссылки сохраняются.' :
        'Будет добавлен цифровой вход. Подстановка в нативный C++ настраивается во FLProg.') :
      (pin ? 'Ключ в скетче: ' + pin.binding :
        'Цифровой вход. Укажите ключ с префиксом ino2ubi_pin_ и используйте его в скетче без объявления переменной.');
    pinForm.hidden = false;
    element('physicalPinName').focus();
  }

  function closePhysicalPinEditor() {
    pinForm.hidden = true;
    editingPhysicalPin = undefined;
  }

  function saveNativeParameter(name, editing, field, idField, creation = {}) {
    if (editing?.name === name) return;
    const writer = window.ino2ubiNativePackage;
    const archive = activeImport();
    const inspected = writer.inspect(archive);
    const block = inspected.result.blocks.find(item => item.key === (activePackageBlock ?? archive.blocks[0]?.key));
    if (!block?.sixxId || editingPackageScope || inspected.result.format !== 'professional')
      throw new Error('Выберите отдельный экземпляр Professional с проверенным графом SIXX.');
    const oldEdits = archive[field] || [];
    const edit = { blockId: block.sixxId, name,
      ...(editing?.sixxId === undefined ? creation : { [idField]: editing.sixxId }) };
    const editIndex = editing?.editIndex;
    const edits = editIndex === undefined ? [...oldEdits, edit] :
      oldEdits.map((previous, index) => index === editIndex ? { ...previous, name } : previous);
    const staged = { ...archive, ...(!inspected.baseline && { scopedProfessional: true }), [field]: edits };
    const native = writer.inspect(staged);
    let project = currentPackage();
    if (!project && native.baseline) {
      project = { ...native.baseline, blocks: tree.update(native.baseline.blocks, block.key,
        node => [{ ...node, workspace: captureWorkspace() }]) };
    }
    if (!project) throw new Error('Нативный граф выбранного блока не поддерживает точечную правку.');
    project = { ...project, reverseImport: staged };
    writer.build(project, native);
    if (packageProject) packageProject = project;
    else openPackageFile(project, block.key, { saved: true });
  }

  element('btnAddPhysicalPin').addEventListener('click', () => openPhysicalPinEditor());
  element('btnCancelPhysicalPin').addEventListener('click', closePhysicalPinEditor);
  pinForm.addEventListener('submit', event => {
    event.preventDefault();
    const name = element('physicalPinName').value.trim();
    try {
      const professional = window.ino2ubiProfessional;
      if (!professional.physicalPinName(name)) throw new Error('Введите непустое название физического пина.');
      if (activeImport()) saveNativeParameter(name, editingPhysicalPin, 'physicalPinEdits', 'pinId');
      else {
        const pins = state.physicalPins || [];
        const pin = { name, binding: editingPhysicalPin?.binding || element('physicalPinBinding').value.trim(),
          characteristic: 'digital-input' };
        const updated = editingPhysicalPin ? pins.map(old => old.binding === pin.binding ? pin : old) : [...pins, pin];
        professional.validatePhysicalPins(updated);
        state = { ...state, physicalPins: updated };
      }
      renderVariables({ keepCandidates: true });
      renderImportInfo();
      setStatus('Физический пин сохранён.');
    } catch (error) { setStatus(error.message, true); }
  });

  const arrayForm = element('specialArrayForm');
  let editingSpecialArray;
  function closeSpecialArrayEditor() {
    arrayForm.hidden = true;
    editingSpecialArray = undefined;
  }
  function openSpecialArrayEditor(array) {
    closePhysicalPinEditor();
    editingSpecialArray = array;
    element('specialArrayName').value = array?.name || '';
    element('specialArrayBinding').value = array?.binding || '';
    element('specialArrayFilter').value = '';
    element('specialArrayBindingField').hidden = Boolean(activeImport() || array);
    element('specialArrayFilterField').hidden = Boolean(array);
    element('specialArrayHint').textContent = array ? 'Меняется только название массива.' : activeImport() ?
      'Привязка массива и вставка тегов в нативный код выполняются во FLProg.' :
      'Задайте ключ с префиксом ino2ubi_array_. В коде используйте ключ с суффиксами _name, _size или _type без объявления переменной.';
    arrayForm.hidden = false;
    element('specialArrayName').focus();
  }
  element('btnAddSpecialArray').addEventListener('click', () => openSpecialArrayEditor());
  element('btnCancelSpecialArray').addEventListener('click', closeSpecialArrayEditor);
  arrayForm.addEventListener('submit', event => {
    event.preventDefault();
    const name = element('specialArrayName').value.trim();
    const filter = element('specialArrayFilter').value;
    try {
      const professional = window.ino2ubiProfessional;
      if (!professional.physicalPinName(name)) throw new Error('Введите непустое название специального массива.');
      if (activeImport()) saveNativeParameter(name, editingSpecialArray, 'specialArrayEdits', 'arrayId', { filter });
      else {
        const arrays = state.specialArrays || [];
        const updated = editingSpecialArray ?
          arrays.map(array => array.binding === editingSpecialArray.binding ? { ...array, name } : array) :
          [...arrays, { name, filter, binding: element('specialArrayBinding').value.trim() }];
        professional.validateSpecialArrays(updated);
        state = { ...state, specialArrays: updated };
      }
      renderVariables({ keepCandidates: true });
      renderImportInfo();
      setStatus('Специальный массив сохранён.');
    } catch (error) { setStatus(error.message, true); }
  });

  function legacyStringParameters(native, blockId, parsed) {
    const block = native?.result.blocks.find(block => block.key === blockId);
    if (block?.format !== 'legacy') return;
    return new Set(block.parameters.filter(parameter => {
      const info = parsed.variables?.[parameter.name];
      return parameter.dataType?.type === 'StringDataType' && parameter.pasteWithoutBrackets === false &&
        parameter.hasDefaultValue === true && typeof parameter.defaultValue === 'string' &&
        info?.role === 'parameter' && info.type === 'String' && info.isInsertWithoutBrackets === false;
    }).map(parameter => parameter.name));
  }

  function requireImportExport(archive = activeImport()) {
    const blockers = packageProject && archive ? window.ino2ubiNativePackage.remaining(archive) : archive?.blockers;
    if (blockers?.length) {
      throw Object.assign(new Error('Экспорт реконструкции недоступен. ' + blockers[0] + ' См. сведения импорта UBI/UBL.'),
        { exportRestriction: true });
    }
  }

  function sketchTarget(code) {
    return { label: hasRemoteXY(code) ? 'Скетч RemoteXY' : 'Скетч Arduino' };
  }

  function rejectChecks(code, result, target = sketchTarget(code)) {
    if (!result.errors.length) return;
    const issues = diagnosticApi.enrich(code, { errors: result.errors,
      issues: (result.issues || []).filter(issue => issue.severity === 'error') }, target);
    const error = diagnosticApi.failure(issues[0]);
    error.diagnostics = issues;
    throw error;
  }

  function completeDependencyScope(parsed) {
    return !packageProject && !activeImport() && !remoteXYMode && !hasGenerationSettings(parsed) &&
      !Object.keys(parsed?.commonCode || {}).length;
  }

  function sketchWarningOptions(parsed, excluded) {
    const related = project => [...(project?.codeParts || []), ...(project?.visibilityGroups || [])]
      .filter(part => part !== excluded).map(part => part.source)
      .concat(Object.values(project?.commonCode || {}).filter(value => typeof value === 'string'));
    return { relatedSource: [...related(parsed), ...related(packageProject?.shared)].join('\n') };
  }

  function legacyWarningOptions(parsed, native, blockId, profile) {
    return { ...sketchWarningOptions(parsed),
      parameterTypes: window.ino2ubiNativePackage.legacyParameterTypes(native, blockId, profile) };
  }

  function legacyLibrarySettings(parsed, native, blockId, profile, archive) {
    return {
      embeddedLibraries: native?.result.blocks.find(block => block.key === blockId)?.libraries,
      libraryAttachmentCount: archive?.files?.length,
      cppWarnings: legacyWarningOptions(parsed, native, blockId, profile),
      legacyStringParameters: legacyStringParameters(native, blockId, parsed)
    };
  }

  function nativeLibraryWarnings(archive) {
    const libraries = new Set((archive?.files || []).map(file => file.path.split('/')[0]).filter(Boolean));
    return [...libraries].map(name => ({ code: 'CPP-LIBRARY-SOURCE', severity: 'info', source: '',
      target: { label: 'Вложенная библиотека «' + name + '»' },
      message: 'Файлы библиотеки входят в исходный архив. Предупреждения из этих файлов относятся к библиотеке.',
      advice: 'Сверьте путь в сообщении компилятора с вложением. Quick Fix применяется к пользовательскому C++.' }));
  }

  function quickFixContext() {
    const { source, core, controllerGroup, en, multiple, name, description, parsedSource, state, adaptation, sourcePlatform, sourceProfile } = captureWorkspace();
    return { source, core, controllerGroup, en, multiple, name, description, parsedSource, state, adaptation, sourcePlatform, sourceProfile,
      archive: activeImport(), packageProject, activePackageBlock, editingPackageScope };
  }

  function quickFixCurrent(context) {
    const now = quickFixContext();
    return Object.keys(context).every(key => context[key] === now[key]);
  }

  function closeQuickFix(restoreFocus = false) {
    const trigger = quickFixDraft?.trigger;
    quickFixDraft = undefined;
    element('quickFixPreview').hidden = true;
    if (restoreFocus) trigger?.focus();
  }

  function resetQuickFix() {
    closeQuickFix();
    quickFixUndo = undefined;
    element('undoQuickFix').hidden = true;
    diagnosticsEl.querySelectorAll('.diagnostic-fix').forEach(button => button.remove());
  }

  function prepareQuickWorkspace(plan, before, native) {
    if (plan.coreMigration && !coreAdaptationAllowed(before))
      throw new Error('Автоматическая адаптация текущего проекта заблокирована.');
    if (plan.target?.kind === 'fragment') {
      const { index } = plan.target;
      const part = before.state.codeParts?.[index];
      if (!part || part.source !== plan.source) throw new Error('Фрагмент изменился. Повторите проверку.');
      const codeParts = before.state.codeParts.map((item, i) => i === index ? { ...item, source: plan.output } : item);
      const candidate = { ...before, state: { ...before.state, codeParts } };
      if (native) window.ino2ubiNativePackage.build(currentPackage(candidate), native);
      else assertCppSyntax(plan.output, plan.target);
      return candidate;
    }
    const { draft, notices } = reconcileSketch(plan.output, before.parsedSource, before.state, false, true);
    if (notices.length) throw new Error(notices[0]);
    const candidate = { ...before, source: plan.output, parsedSource: plan.output, state: draft,
      platformReview: { mode: before.platformReview?.mode === 'saved' ? 'saved' : 'manual' } };
    if (native) window.ino2ubiNativePackage.build(currentPackage(candidate), native);
    else if (activeImport()) buildStandalone(candidate.source, candidate.state, candidate);
    return candidate;
  }

  function openQuickFix(plan, context, native, trigger) {
    if (!quickFixCurrent(context)) {
      setStatus('Код или настройки изменились. Повторите проверку перед исправлением.', true);
      return;
    }
    quickFixDraft = { plan, context, native, trigger };
    fillAdaptationList('quickFixReasons', plan.reasons);
    window.ino2ubiEditorUI.renderDiff(element('quickFixChanges'), plan);
    element('quickFixStatus').hidden = true;
    element('quickFixPreview').hidden = false;
    element('cancelQuickFix').focus();
  }

  function refreshQuickDiagnostics() {
    const code = codeInput.value;
    try {
      assertCppSyntax(code);
      const parsed = parsedSource === code ? state : window.parseArduinoCode(code);
      const native = packageProject && window.ino2ubiNativePackage.inspect(activeImport());
      const checks = native?.mode === 'professional' ?
        { errors: [], issues: professionalWarnings(currentPackage(), native) } : runChecks(code, parsed);
      if (!packageProject && !checks.errors.length && !activeImport()?.blockers.length) {
        const fragments = assertFragmentSyntax(parsed, {}, captureWorkspace());
        checks.issues = mergeFragmentDiagnostics(checks, fragments);
        buildStandalone(code, parsed);
      }
      showEsp32Diagnostics(checks, code);
      return checks.errors.length;
    } catch (error) {
      showDiagnosticFailure(error, { source: code });
      return 1;
    }
  }

  element('cancelQuickFix').addEventListener('click', () => closeQuickFix(true));
  element('quickFixPreview').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeQuickFix(true); }
  });
  element('applyQuickFix').addEventListener('click', () => {
    const pending = quickFixDraft;
    if (!pending) return;
    try {
      if (!quickFixCurrent(pending.context)) throw new Error('Код или настройки изменились. Повторите проверку перед исправлением.');
      const before = captureWorkspace();
      const candidate = prepareQuickWorkspace(pending.plan, before, pending.native);
      if (pending.plan.coreMigration) assertNoNewCoreErrors(before, runChecks(candidate.source, candidate.state, candidate));
      showWorkspace(candidate);
      quickFixUndo = { before, context: quickFixContext() };
      element('undoQuickFix').hidden = false;
      const count = refreshQuickDiagnostics();
      setStatus('Исправление применено. Ошибок после повторной проверки: ' + count + '.', count > 0);
    } catch (error) {
      const status = element('quickFixStatus');
      status.textContent = error.message;
      status.hidden = false;
    }
  });
  element('undoQuickFix').addEventListener('click', () => {
    const undo = quickFixUndo;
    if (!undo || !quickFixCurrent(undo.context)) {
      resetQuickFix();
      setStatus('После исправления код или настройки изменились. Отмена недоступна.', true);
      return;
    }
    showWorkspace(undo.before);
    const count = refreshQuickDiagnostics();
    setStatus('Исправление отменено. Ошибок после повторной проверки: ' + count + '.', count > 0);
  });

  function findQuickFixes(issues, source) {
    const context = quickFixContext();
    if (source !== context.source || remoteXYMode || hasRemoteXY(source) || editingPackageScope) return null;
    const archive = activeImport();
    const native = archive && packageProject && window.ino2ubiNativePackage.inspect(archive);
    if (archive && (native && !native.baseline || !native && archive.blockers.length)) return null;
    if (native?.baseline && (archive.nativeFragmentEdits?.length || archive.specialArrayEdits?.length ||
        window.ino2ubiNativePackage.specialArrayArchive(native.result))) return null;
    const groups = new Map();
    const quickFix = window.ino2ubiQuickFix;
    for (const issue of issues) {
      const { target } = issue;
      if (target.setting || target.shared || (target.blockId != null && target.blockId !== activePackageBlock) ||
          (issue.severity !== 'error' && !quickFix.eligibleWarning(issue.code))) continue;
      if (target.kind && (target.kind !== 'fragment' || state.codeParts?.[target.index]?.source !== issue.source)) continue;
      if (target.kind === 'fragment' && state.codeParts?.[target.index]?.nativeReadOnly) continue;
      if (!target.kind && source !== issue.source) continue;
      const key = target.kind ? target.index : null;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(issue);
    }
    if (!groups.size) return null;
    const parsed = parsedSource === source ? state : window.parseArduinoCode(source);
    const singles = new Map(), batches = [];
    const before = captureWorkspace();
    for (const [index, targets] of groups) {
      const target = targets[0].target, part = index === null ? undefined : state.codeParts[index];
      const warningOptions = part ? (native?.mode === 'professional' ?
        window.ino2ubiNativePackage.warningOptions(native, activePackageBlock, state, index, source) :
        { section: part.section, relatedSource: source + '\n' + sketchWarningOptions(state, part).relatedSource }) :
        legacyWarningOptions(parsed, native, activePackageBlock, getProfile());
      const plans = quickFix.plan(part?.source ?? source, targets, getProfile(), {
        native: Boolean(archive), coreOrigin: { board: before.sourcePlatform, id: before.sourceProfile },
        allowCoreMigration: !part && platformAdaptation.coreTransition({ board: before.sourcePlatform, id: before.sourceProfile }, getProfile()) && coreAdaptationAllowed(before), dependencyScopeComplete: !part && completeDependencyScope(parsed), warningOptions,
        ...(part && { syntaxOptions: { body: ['setup', 'loop'].includes(part.section), bodySection: part.section, flow: true } }),
        legacyStringParameters: legacyStringParameters(native, activePackageBlock, parsed)
      });
      const checked = new Map();
      const usable = plan => {
        plan.target = part && target;
        if (!archive) return true;
        if (!checked.has(plan.output)) {
          try { prepareQuickWorkspace(plan, before, native); checked.set(plan.output, true); }
          catch (_) { checked.set(plan.output, false); }
        }
        return checked.get(plan.output);
      };
      for (const [issue, plan] of plans.singles) {
        if (usable(plan)) singles.set(issue, plan);
      }
      if (plans.batch && usable(plans.batch)) batches.push({ plan: plans.batch, name: part?.name });
    }
    return { singles, batches, context, native };
  }

  function quickFixButton(text, title, plan, found) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary diagnostic-fix';
    button.textContent = text;
    button.title = title;
    button.addEventListener('click', () => openQuickFix(plan, found.context, found.native, button));
    return button;
  }

  function replacementRestriction() {
    if (activeImport() || packageProject) return 'Изменение нативного графа или связанного проекта заблокировано.';
    if (remoteXYMode || workspaceAdaptation) return 'Для текущего состояния проекта замена библиотеки не подтверждена.';
    return '';
  }

  function commitLibraryReplacement(project) {
    const reason = replacementRestriction();
    if (reason) throw new Error(reason);
    const before = captureWorkspace();
    const workspace = { ...before, source: project.code, parsedSource: project.code, state: project.parsed,
      platformReview: { mode: 'manual' } };
    const checks = runChecks(workspace.source, workspace.state, workspace);
    rejectChecks(workspace.source, checks);
    buildStandalone(workspace.source, workspace.state, workspace);
    showWorkspace(workspace);
    return () => showWorkspace(before);
  }

  function showEsp32Diagnostics(result, code) {
    diagnosticsEl.textContent = '';
    const plans = result.libraryReplacements || [];
    const assessments = plans.filter(plan => !plan.hideFromPreview);
    const automatic = assessments.filter(plan => !plan.manualOnly);
    const optional = assessments.some(plan => plan.manualOnly);
    const alternatives = new Set(assessments.map(plan => plan.header));
    const display = issue => {
      if (issue.severity !== 'info') return true;
      if (issue.libraryNotice === 'compatible') return false;
      if (!issue.libraryHeaders?.length) return true;
      if ((issue.source ?? code) !== code || (issue.target?.blockId != null && issue.target.blockId !== activePackageBlock) ||
          (issue.target?.kind && issue.target.kind !== 'sketch')) return true;
      return !issue.libraryHeaders.every(header => alternatives.has(header));
    };
    const enriched = Array.isArray(result) ? result.filter(display) :
      diagnosticApi.enrich(code, { ...result, issues: result.issues?.filter(display) }, sketchTarget(code));
    const expanded = window.ino2ubiPlatformCompatibility.supported(getProfile());
    const issues = diagnosticApi.unique(diagnosticApi.forDisplay(code, enriched).filter(item =>
      item.severity === 'error' || item.code.startsWith('PLATFORM-') || item.code.startsWith('ESP8266-') ||
      item.code === 'CPP-LIBRARY-SOURCE' || item.code === 'INO-RECONSTRUCTION-INCOMPLETE' || window.ino2ubiCppWarnings.has(item.code) ||
      (expanded && item.severity === 'warning' &&
        /^(?:MULTI-RESOURCE|GPIO-MODE|RESOURCE-(?:REINIT|DUPLICATE)|CALLBACK-BLOCK|BLOCKING-IO)$/.test(item.code))));
    const report = libraryReplacementControls.renderReport();
    diagnosticsEl.hidden = issues.length === 0 && assessments.length === 0 && !report;
    if (diagnosticsEl.hidden) return;
    const fixes = findQuickFixes(issues, code);
    const heading = document.createElement('strong');
    const counts = ['error', 'warning', 'info'].map(severity => issues.filter(issue => issue.severity === severity).length);
    heading.textContent = 'Проверка ino2ubi / ' + coreLabel() + ': ' + (expanded || counts[1] || counts[2] ?
      'ошибки — ' + counts[0] + ', предупреждения — ' + counts[1] + ', рекомендации — ' + counts[2] :
      counts[0] + ' ошибок');
    diagnosticsEl.appendChild(heading);
    const replacementContext = { profile: getProfile(), code, files: activeImport()?.files || [] };
    const replacement = libraryReplacementControls.render(automatic, replacementContext);
    if (replacement) diagnosticsEl.appendChild(replacement);
    if (optional) {
      const request = document.createElement('button');
      request.type = 'button';
      request.className = 'btn btn-secondary';
      request.dataset.libraryReplacementRequest = '';
      request.textContent = 'Рассмотреть замену библиотек';
      request.addEventListener('click', () => {
        if (codeInput.value !== code || getProfile().id !== replacementContext.profile.id) return;
        replacement?.remove();
        const preview = libraryReplacementControls.render(assessments, replacementContext);
        if (preview) { request.replaceWith(preview); preview.open = true; }
      });
      diagnosticsEl.appendChild(request);
    }
    if (report) diagnosticsEl.appendChild(report);
    for (const { plan, name } of fixes?.batches || []) diagnosticsEl.appendChild(quickFixButton(
      'Исправить все безопасные ошибки' + (name ? ' · ' + name : ''),
      'Предпросмотр независимых исправлений', plan, fixes));
    const list = document.createElement('div');
    list.className = 'diagnostic-list';
    for (const issue of issues) {
      const item = document.createElement('div');
      item.className = 'diagnostic-item diagnostic-' + issue.severity;
      const label = document.createElement('div');
      label.className = 'diagnostic-message';
      label.textContent = `[${issue.code}] ${issue.origin}. ${issue.message.replace(` [${issue.code}]`, '')}`;
      item.appendChild(label);
      const fix = fixes?.singles.get(issue);
      if (fix) item.appendChild(quickFixButton('Исправить', fix.reasons[0], fix, fixes));
      if (issue.line !== null || issue.target.setting) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'diagnostic-line';
        jump.textContent = issue.line === null ? 'Перейти к настройке' :
          `Строка ${issue.line}, столбец ${issue.column} — перейти к коду`;
        jump.title = fix ? 'Перейти к подтверждённому месту исправления' : 'Перейти к месту диагностики; точная замена не подтверждена';
        jump.addEventListener('click', () => jumpToDiagnostic(issue, fix));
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
        advice.textContent = (issue.severity === 'info' ? '' : 'Как исправить: ') + issue.advice;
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

  function assertFragmentSyntax(project, target = {}, workspace) {
    const issues = [], claims = [];
    const profile = compat.profileForWorkspace(workspace);
    const platform = window.ino2ubiPlatformCompatibility;
    const location = label => [target.label, label].filter(Boolean).join(' · ');
    const check = (source, fragment) => {
      // Verified native templates can split one C++ statement across slots.
      // Syntax and platform checks apply to the assembled sketch.
      const container=project.nativeContainerPlan;
      if (container?.complete && (container.activeGeneration || container.editableQuotedStrings) && fragment.kind==='fragment') return;
      assertCppSyntax(source, fragment);
      if (!platform.supported(profile)) return;
      const excluded = fragment.kind === 'fragment' ? project.codeParts?.[fragment.index] : project.visibilityGroups?.[fragment.index];
      const result = platform.analyze(source, null, profile, { ...workspace,
        cppWarnings: { section: fragment.section, relatedSource: (workspace?.source || '') + '\n' +
          sketchWarningOptions(project, excluded).relatedSource } });
      const conditional = excluded && (excluded.condition || (excluded.conditionType ?? 'none') !== 'none');
      if (conditional) {
        const hardware = result.issues.some(issue => /^PLATFORM-STM32-/.test(issue.code)) || result.claims.some(claim => claim.key.startsWith('stm32-timer:'));
        result.issues = result.issues.filter(issue => !/^PLATFORM-STM32-/.test(issue.code));
        if (hardware) result.issues.push({ code: 'PLATFORM-STM32-CONDITION', severity: workspace?.multiple ? 'warning' : 'info', offset: 0,
          message: 'Активность аппаратного кода STM32F103 зависит от условия генерации.', advice: 'Проверьте активную ветвь в FLProg: ' + excluded.condition });
      }
      const errors = result.issues.filter(issue => issue.severity === 'error');
      rejectChecks(source, { errors: errors.map(issue => issue.message), issues: errors }, fragment);
      issues.push(...result.issues.map(issue => ({ ...issue, target: fragment })));
      claims.push(...result.claims.filter(claim => !conditional || !claim.key.startsWith('stm32-timer:')).map(claim => ({ ...claim, source, target: fragment })));
    };
    for (const [section, source] of Object.entries(project.commonCode || {})) {
      if (typeof source === 'string' && source.trim()) check(source,
        { ...target, kind: 'common', section, label: location('Общий код ' + section) });
    }
    for (const [kind, parts] of [['fragment', project.codeParts], ['group', project.visibilityGroups]]) {
      for (const [index, part] of (parts || []).entries()) if (typeof part?.source === 'string') {
        check(part.source, { ...target, kind, index, section: part.section, label: location(part.name) });
      }
    }
    return { issues, claims };
  }

  function mergeFragmentDiagnostics(checks, fragments) {
    const issues = [...(checks.issues || []), ...fragments.issues];
    const claims = [...(checks.claims || []), ...fragments.claims].filter(claim => claim.key.startsWith('stm32-timer:'));
    for (const issue of window.ino2ubiStm32Resources.conflicts(claims)) {
      if (!issues.some(existing => existing.code === issue.code && existing.source === issue.source &&
          existing.offset === issue.offset && existing.target?.kind === issue.target?.kind &&
          existing.target?.index === issue.target?.index)) issues.push(issue);
    }
    return issues;
  }

  function selectSyntaxOffset(control, offset, insertion = false) {
    control.focus();
    control.setSelectionRange(offset, Math.min(offset + (insertion ? 0 : 1), control.value.length));
    const lineHeight = parseFloat(getComputedStyle(control).lineHeight) || 20;
    const line = control.value.slice(0, offset).split('\n').length;
    control.scrollTop = Math.max(0, (line - 3) * lineHeight);
  }

  function jumpToDiagnostic({ target, source, offset, endOffset, code }, fix) {
    const insertion = code === 'CPP-MISSING-SEMICOLON';
    if (target.blockId != null && packageProject && target.blockId !== activePackageBlock &&
        tree.entries(packageProject.blocks).some(entry => entry.node.id === target.blockId)) {
      selectPackageBlock(target.blockId);
      packageEditor.refresh();
    }
    if (target.kind === 'generation-preview') {
      importCodeView.value = 'generation';
      renderImportCodeView();
      element('generationPreviewCode').scrollIntoView?.({ block: 'nearest' });
      return;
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
      if (control && offset != null && control.value === source) {
        selectSyntaxOffset(control, offset, insertion);
        if (Number.isInteger(endOffset)) control.setSelectionRange(offset, endOffset);
      }
    } else {
      if (importCodeView.value !== 'reconstruction') {
        importCodeView.value = 'reconstruction';
        renderImportCodeView();
      }
      if (codeInput.value !== source && target.loaded) codeInput.value = source;
      if (codeInput.value === source && offset != null) {
        const editor = window.ino2ubiEditorUI;
        if (editor) editor.reveal(...(Number.isInteger(endOffset) ? [offset, endOffset] : editor.diagnosticRange(source, offset, code, fix)));
        else selectSyntaxOffset(codeInput, offset, insertion);
      }
    }
  }

  function showDiagnosticFailure(error, { source = codeInput.value, loaded = false, prefix = '' } = {}) {
    const issues = diagnosticApi.fromError(error, source, sketchTarget(source));
    if (loaded) for (const issue of issues) issue.target.loaded = true;
    showEsp32Diagnostics(issues, source);
    setStatus(prefix + error.message, true);
  }

  function showImportRestriction(error) {
    renderImportInfo();
    const restriction = element('ubiExportRestriction');
    restriction.hidden = false;
    restriction.textContent = briefImportRestriction(error.message);
    const item = document.createElement('li');
    item.textContent = error.message;
    element('ubiTechnicalMessages').prepend(item);
  }

  function briefImportRestriction(message) {
    if (/Ссылка SIXX .* выходит за пределы/.test(message))
      return 'Выбранный контейнер зависит от объектов каталога. Экспортируйте связанный пакет .ubl.';
    if (/sixx\.|\bSIXX\s+\S+\s|(?:UserCodeMultiBlock|CodeUserBlock)\w|\/[^\s/]+\//i.test(message))
      return 'Экспорт ограничен. Не удалось подтвердить сохранность нативной структуры. Подробности в разделе реконструкции.';
    return message;
  }

  function remoteXYChecks(data) {
    // Подсказки RemoteXY не показываются в режиме «только ошибки».
    return { errors: [], warnings: [] };
  }

  function selectedLibraryReplacements(code) {
    if (!code.trim() || !window.ino2ubiPlatformCompatibility.supported(getProfile())) return [];
    const parsed = parsedSource === code ? state : window.parseArduinoCode(code);
    return runChecks(code, parsed).libraryReplacements;
  }

  btnCheckEsp32.addEventListener('click', function () {
    const code = codeInput.value;
    const platform = getProfile().board;
    if (!code.trim() && !packageProject) {
      showEsp32Diagnostics({ errors: ['Исходный код пуст.'], warnings: [] }, code);
      setStatus('Вставьте код ' + platform + '.', true);
      return;
    }
    try {
      let result;
      if (state.nativeContainerPlan?.activeGeneration && parsedSource===code) result=runChecks(code,state);
      else if (packageProject) {
        const project = currentPackage();
        const native = window.ino2ubiNativePackage.inspect(project.reverseImport);
        const professionalNative = native?.mode === 'professional' && !project.roleReconstruction;
        const fullNativeReview = professionalNative && (getProfile().experimental || getProfile().board === 'STM32F103');
        const issues = fullNativeReview ? professionalWarnings(project, native) : buildPackage(project, { exporting: true }).platformIssues;
        if (professionalNative && !fullNativeReview) {
          for (const issue of professionalWarnings(project, native).filter(issue => /^PLATFORM-STM32-/.test(issue.code)))
            if (!issues.some(existing => existing.code === issue.code && existing.source === issue.source && existing.offset === issue.offset)) issues.push(issue);
        }
        const errors = professionalNative ? (issues || []).filter(issue => issue.severity === 'error' &&
          (fullNativeReview || /^PLATFORM-STM32-/.test(issue.code))).map(issue => issue.message) : [];
        result = { errors, issues, libraryReplacements: selectedLibraryReplacements(code) };
      } else if (!activeImport() && hasRemoteXY(code)) {
        assertCppSyntax(code);
        if (getCoreVersion() !== '2.0.17') throw new Error('RemoteXY адаптер проверяется только для ESP32 Core 2.0.17.');
        const workspace = prepareRemoteWorkspace({ ...captureWorkspace(), parsedSource: code },
          remoteXYMode ? { previous: state, previousSource: parsedSource } : undefined);
        result = remoteXYChecks(workspace.remoteData);
      } else {
        requireImportExport();
        assertCppSyntax(code);
        const parsed = parsedSource === code ? state : window.parseArduinoCode(code);
        result = runChecks(code, parsed);
        if (!result.errors.length) {
          const fragments = assertFragmentSyntax(parsed, {}, captureWorkspace());
          result.issues = mergeFragmentDiagnostics(result, fragments);
          buildStandalone(code, parsed);
        }
      }
      showEsp32Diagnostics(result, code);
      setStatus(result.errors.length ? 'Найдены ошибки ' + platform + '/ino2ubi: ' + result.errors.length :
        'Проверка ' + platform + ' и ino2ubi: ошибок нет',
        result.errors.length > 0);
    } catch (error) {
      if (!activeImport() || !error.exportRestriction) {
        showDiagnosticFailure(error, { source: code });
        return;
      }
      showImportRestriction(error);
      try {
        assertCppSyntax(code);
        const parsed = parsedSource === code ? state : window.parseArduinoCode(code);
        const checks = runChecks(code, parsed);
        showEsp32Diagnostics(checks, code);
        setStatus('Ошибки C++ и профиля: ' + checks.errors.length + '. ' + briefImportRestriction(error.message), checks.errors.length > 0);
      } catch (syntaxError) {
        showDiagnosticFailure(syntaxError, { source: code });
      }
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
  let ubiSelection;
  function closeUbiPicker(retainCatalogue = false) {
    if (!retainCatalogue) ubiSelection = undefined;
    element('btnReopenUbl').hidden = !ubiSelection;
    element('btnExportFullUbl').hidden = true;
    element('ubiPicker').hidden = true;
    element('ubiPickerDetails').hidden = true;
    element('ubiPickerDetails').open = false;
    element('ubiPickerMessages').replaceChildren();
    element('ubiChoice').disabled = element('btnImportUbi').disabled = false;
    if (!retainCatalogue) {
      element('ubiSearch').value = '';
      element('ubiChoiceFormat').textContent = '';
    }
  }

  function showUbiPickerError(message, lines) {
    const details = element('ubiPickerDetails');
    details.hidden = false;
    details.open = false;
    element('ubiPickerMessages').replaceChildren(...lines.map(line => {
      const li = document.createElement('li');
      li.textContent = line;
      return li;
    }));
    element('ubiPicker').hidden = false;
    setStatus('Ошибка импорта UBI/UBL. ' + message, true);
  }

  function openUbiChoice(selection, option) {
    if (!option) throw new Error('Выберите доступный блок или пакет.');
    const catalogue = selection.result.tree?.type === 'BlocksLibraryGroup';
    const scope = JSON.stringify([option.tree.key, option.keys]);
    if (catalogue && selection.currentScope !== undefined && (activeImport()?.original === selection.currentOriginal || fullEditSession?.archive === selection.currentOriginal && !activeImport()))
      selection.workspaces.set(selection.currentScope, packageProject ? { package: currentPackage() } : { workspace: captureWorkspace() });
    let imported = catalogue && selection.workspaces.get(scope);
    if (!imported) {
      const selected = reverseProject.select(selection.result, option);
      const inferred = inferredPlatform(platformDetection.fromUbi(selected.result, selected.option));
      imported = reverseProject.project(selected.result, selected.option, { filename: selection.filename, core: inferred.core });
      const origin = compat.sourcePlatformSettings(inferred);
      const workspaces = imported.package ? tree.entries(imported.package.blocks).filter(({ node }) => !tree.isFolder(node))
        .map(({ node }) => node.workspace) : [imported.workspace];
      for (const workspace of workspaces) Object.assign(workspace, origin, compat.targetGroupSettings(compat.profileForWorkspace(inferred)), { platformReview: inferred.platformReview });
      const archive = imported.package?.reverseImport || imported.workspace.reverseImport;
      archive.importTarget = {core:inferred.core,controllerGroup:inferred.controllerGroup};
      archive.exportReserved = window.ino2ubiNativePackage.newExportIdentity(selection.result).reserved;
      if (imported.workspace && !imported.workspace.reverseImport.blockers.length) {
        try { buildStandalone(imported.workspace.source, imported.workspace.state, imported.workspace); }
        catch (error) { imported.workspace.reverseImport.blockers.push('Проверка генератором: ' + error.message); }
      }
    }
    if (imported.package) {
      const leaves = tree.entries(imported.package.blocks).filter(({ node }) => !tree.isFolder(node));
      const active = option.individual ? leaves[option.keys.indexOf(option.activeId)]?.node.id : imported.activeId;
      openPackageFile(imported.package, active);
      document.querySelector(option.individual || isStandaloneProfessional(packageProject) ?
        '[data-tab="variables"]' : '[data-tab="package"]').click();
    } else {
      const workspace = imported.workspace;
      if (packageProject) leavePackageMode(workspace);
      else showWorkspace(workspace);
      document.querySelector('[data-tab="variables"]').click();
    }
    if (catalogue) {
      selection.currentScope = scope;
      selection.currentOriginal = activeImport()?.original;
      fullEditSession = undefined;
    }
    closeUbiPicker(catalogue);
    collapseImportInfo();
    const checks = getProfile() === esp8266.target && !activeImport()?.blockers.length ? runChecks(codeInput.value, state) : null;
    if (checks) showEsp32Diagnostics(checks, codeInput.value);
    const reconstructionReasons = reverseProject.reconstructionIssues(codeInput.value);
    if (reconstructionReasons.length) {
      setStatus('Реконструкция INO неполная: ' + reconstructionReasons.join(' '), checks?.errors.length > 0);
      return;
    }
    setStatus('Открыта реконструкция из ' + selection.filename + '.' +
      (selection.result.opaqueBlocks?.length ? ' FBD пропущено: ' + selection.result.opaqueBlocks.length + '.' : '') +
      (checks?.errors.length ? ' Ошибок профиля и преобразования: ' + checks.errors.length + '.' : ''), checks?.errors.length > 0);
  }

  function collapseImportInfo() {
    element('ubiImportInfo').open = element('ubiTechnicalDetails').open = false;
  }

  function catalogueOptions(result, choices, query = '') {
    if (result.tree?.type !== 'BlocksLibraryGroup' && result.format !== 'mixed' && !result.opaqueBlocks?.length)
      return choices.map((choice, i) => new Option(choice.title, String(i)));
    const entries = new Map(choices.map((choice, i) => [choice.entry, [choice.title, String(i)]]));
    const blocks = new Map(result.blocks.map(block => [block.key, block]));
    const options = [];
    function row(label, depth, value) {
      const item = new Option('\u00a0\u00a0'.repeat(depth) + label, value ?? '');
      item.disabled = value === undefined;
      options.push(item);
    }
    const blockCount = node => node.block !== undefined ? 1 : (node.items || [])
      .reduce((total, child) => total + blockCount(child), 0);
    function firstBlock(node) {
      if (node.block !== undefined) return blocks.get(node.block);
      for (const child of node.items || []) {
        const found = firstBlock(child);
        if (found) return found;
      }
    }
    function visit(node, depth, inheritedMatch = false) {
      const selected = entries.get(node.key);
      const block = blocks.get(node.block);
      const matches = inheritedMatch || !query || [node.name, block?.name, block?.label, selected?.[0]]
        .some(name => name?.toLocaleLowerCase().includes(query));
      if (node.shared || node.items) {
        const start = options.length;
        const count = blockCount(node);
        const onlyBlock = node.shared && count === 1 ? firstBlock(node) : undefined;
        const name = node.name || onlyBlock?.name || onlyBlock?.label || (node.shared ? 'Professional' : 'Папка');
        const label = node.shared ? 'Пакет «' + name + '»' : 'Папка «' + name + '»';
        row('Начало · ' + (selected?.[0] ?? label + ' · блоков: ' + count), depth, selected?.[1]);
        node.items.forEach(child => visit(child, depth + 1, matches));
        if (!matches && options.length === start + 1) {
          options.pop();
          return;
        }
        row('Конец · ' + label, depth);
      } else if (!matches) return;
      else if (selected) row(selected[0], depth, selected[1]);
      else if (node.kind === 'opaque') row('FBD пропущен · ' + (node.opaque.label || node.opaque.name || node.opaque.sixxId), depth);
      else row('Блок недоступен', depth);
    }
    visit(result.tree, 0);
    return options;
  }

  function updateUbiChoice() {
    const value = element('ubiChoice').value;
    const choice = value === '' ? undefined : ubiSelection?.choices[Number(value)];
    const selected = ubiSelection?.result.blocks.filter(block =>
      choice?.individual ? block.key === choice.activeId : choice?.keys.includes(block.key));
    const formats = new Set(selected?.map(block => block.format === 'professional' ? 'Professional' : 'Basic'));
    element('ubiChoiceFormat').textContent = choice ? Array.from(formats).join(' / ') + ' · блоков: ' + choice.keys.length :
      'Нет доступного блока';
    element('btnImportUbi').disabled = !choice;
  }

  function showUbiCatalogue() {
    const selection = ubiSelection;
    if (!selection) return;
    const picker = element('ubiChoice');
    const previous = picker.value;
    const query = element('ubiSearch').value.trim().toLocaleLowerCase();
    picker.replaceChildren(...catalogueOptions(selection.result, selection.choices, query));
    const enabled = Array.from(picker.options).filter(option => !option.disabled);
    picker.value = enabled.find(option => option.value === previous)?.value ?? enabled[0]?.value ?? '';
    element('ubiSearchRow').hidden = selection.result.tree?.type !== 'BlocksLibraryGroup';
    element('btnExportFullUbl').hidden = !canExportFullUbl(selection);
    element('ubiPicker').hidden = false;
    element('btnReopenUbl').hidden = true;
    updateUbiChoice();
  }
  element('ubiSearch').addEventListener('input', showUbiCatalogue);
  element('ubiChoice').addEventListener('change', updateUbiChoice);
  element('btnReopenUbl').addEventListener('click', () => {
    showUbiCatalogue();
    element('ubiSearch').focus();
  });

  btnOpenUbi.addEventListener('click', () => fileUbi.click());
  fileUbi.addEventListener('change', async () => {
    const file = fileUbi.files[0];
    if (!file) return;
    fullEditSession = undefined;
    const request = ++sourceLoad;
    closeUbiPicker();
    fileIno.value = '';
    fileUbi.value = '';
    setStatus('Чтение UBI/UBL…');
    try {
      const result = window.ino2ubiReverseParser.parse(await file.arrayBuffer());
      if (request !== sourceLoad) return;
      const error = result.diagnostics.find(issue => issue.severity === 'error');
      if (error && (result.format !== 'mixed' || result.opaqueBlocks?.length)) {
        element('ubiChoice').replaceChildren();
        element('ubiChoice').disabled = element('btnImportUbi').disabled = true;
        showUbiPickerError(error.code === 'XML_ENCODING' ? 'Не удалось определить или прочитать кодировку файла UBI/UBL.' :
          'Нативная структура файла не прошла проверку.',
          result.diagnostics.filter(issue => issue.severity === 'error').map(issue =>
            issue.message + (issue.path ? ' ' + issue.path : '')));
        return;
      }
      const choices = reverseProject.choices(result);
      if (!choices.length) throw new Error(result.opaqueBlocks?.length && !result.blocks.length ? 'В файле нет Code-блоков. FBD не поддерживаются.' : 'В файле нет поддерживаемых экспортируемых блоков.');
      const selection = { result, choices, filename: file.name, workspaces: new Map() };
      if (choices.length === 1 && result.format !== 'mixed' && !canExportFullUbl(selection)) openUbiChoice(selection, choices[0]);
      else {
        ubiSelection = selection;
        const picker = element('ubiChoice');
        picker.replaceChildren();
        showUbiCatalogue();
        picker.focus({ preventScroll: true });
        setStatus('Выберите блок или связанный пакет.' + (result.opaqueBlocks?.length ? ' FBD пропущено: ' + result.opaqueBlocks.length + '.' : ''));
      }
    } catch (error) {
      if (request === sourceLoad) setStatus('Ошибка импорта UBI/UBL: ' + error.message, true);
    }
  });
  // Export the validated original catalogue, not a regeneration of the selected block.
  function canExportFullUbl(selection) {
    const result = selection?.result;
    return !!(result?.tree?.type === 'BlocksLibraryGroup' && result.source?.bytes?.length &&
      !result.diagnostics.some(issue => issue.severity === 'error'));
  }
  element('btnExportFullUbl').addEventListener('click', () => {
    if (!canExportFullUbl(ubiSelection)) return;
    const name = ubiSelection.filename.split(/[\\/]/).pop().replace(/\.(?:ubi|ubl)$/i, '') || 'library';
    downloadBlob(new Blob([ubiSelection.result.source.bytes]), name + '.ubl');
    setStatus('Полная библиотека UBL экспортирована без изменений. Выбор блока остаётся доступен.');
  });
  element('btnImportUbi').addEventListener('click', () => {
    if (!ubiSelection) return;
    updateUbiChoice();
    const value = element('ubiChoice').value;
    try { openUbiChoice(ubiSelection, value === '' ? undefined : ubiSelection.choices[Number(value)]); }
    catch (error) {
      showUbiPickerError(error.exportRestriction ? 'Не удалось безопасно отделить выбранный блок или пакет.' :
        briefImportRestriction(error.message), error.importDetails || [error.message]);
    }
  });
  element('btnCancelUbi').addEventListener('click', () => {
    closeUbiPicker(ubiSelection?.currentScope !== undefined);
    setStatus('');
    btnOpenUbi.focus();
  });
  btnLoad.addEventListener('click', function () { fileIno.click(); });
  fileIno.addEventListener('change', async function () {
    const file = fileIno.files[0];
    if (!file) return;
    fullEditSession = undefined;
    const request = ++sourceLoad;
    closeUbiPicker();
    const targetPackage = packageProject;
    const targetBlock = activePackageBlock;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request !== sourceLoad) return;
      const data = compat.openSourceFile(file.name, bytes);
      if (data.kind === 'code' && (targetPackage !== packageProject || targetBlock !== activePackageBlock))
        throw new Error('Выбранный блок изменился во время чтения файла. Откройте скетч заново.');
      if (data.package !== undefined) {
        openPackageFile(data.package, data.settings.activeBlockId, { saved: true });
        if (isStandaloneProfessional(packageProject)) document.querySelector('[data-tab="variables"]').click();
        collapseImportInfo();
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
        collapseImportInfo();
        if (checks) showEsp32Diagnostics(checks, workspace.source);
        const detail = checks ? ' Ошибок: ' + checks.errors.length : ' Черновик. Разберите исходник перед экспортом.';
        const notices = workspace.notices?.length ? ' ' + workspace.notices.join(' ') : '';
        setStatus('Открыт проект ino2ubi: ' + file.name + '.' + detail + notices, checks?.errors.length > 0);
      } else {
        const source = normalizeSource(data.code);
        const { en, multiple, eeprom, bidirectional } = captureWorkspace();
        const isRemote = hasRemoteXY(source);
        const ws = { ...emptyWorkspace(), name: data.name || 'Custom Block', source, en, multiple, eeprom, bidirectional,
          ...inferSketchPlatform(source, isRemote) };
        if (isRemote) {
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
    if ((fresh.nativeContainerPlan || saved.nativeContainerPlan) &&
        JSON.stringify(fresh.nativeContainerPlan) !== JSON.stringify(saved.nativeContainerPlan))
      throw new Error('JSON: метаданные нативного контейнера не соответствуют исходному INO.');
    if (saved.nativeOutputBindings !== undefined)
      reverseProject.restoreOutputBindingState(fresh,code,saved.nativeOutputBindings,saved.variables);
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
      description: restored.blockDescription, en: restored.enableInput, multiple: restored.allowMultipleInstances, exportMode: restored.exportMode,
      core: compat.profileForId(restored.targetProfile, restored.controllerGroup).core, ...compat.targetGroupSettings(compat.profileForId(restored.targetProfile, restored.controllerGroup)), eeprom: String(data.settings.remoteXYEepromOffset ?? '0'),
      platformReview: { mode: 'saved' },
      bidirectional: Boolean(data.settings.remoteXYBidirectional ?? true) };
    workspace.exportIdentity = window.ino2ubiNativePackage.restoreExportIdentity(data.exportIdentity);
    const adaptation = restoreAdaptation(data.adaptation);
    Object.assign(workspace, restored.sourcePlatform || data.reverseImport ? compat.sourcePlatformSettings(restored) :
      adaptation ? compat.sourcePlatformSettings(adaptation.before) : originFromAnalysis(platformDetection.fromSource(source)),
    adaptation && { adaptation });
    if (data.reverseImport !== undefined) {
      reverseProject.validateArchive(data.reverseImport);
      if (data.reverseImport.nativeFragmentEdits?.length)
        throw new Error('Нативные правки должны храниться в JSON пакета Professional.');
      workspace.reverseImport = reverseProject.restoreStandaloneLibraryArchive(data.reverseImport);
      workspace.state = restoreParsedState(data.parsed, last);
      const checks = workspace.core === esp8266.target.core && last === source && !workspace.reverseImport.blockers.length ?
        runChecks(source, workspace.state, workspace) : null;
      return { workspace, checks };
    }
    if (last === null) return { workspace, checks: null };
    let checks;
    if (hasRemoteXY(last)) {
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

  function targetSelectionChanged() {
    element('stm32GroupLabel').hidden = getProfile().board !== 'STM32F103';
    if (getProfile().board !== 'STM32F103') stm32Group.value = DEFAULT_STM32F103_GROUP;
    libraryReplacementControls.invalidate();
    resetQuickFix();
    btnCheckEsp32.textContent = 'Проверить ' + getProfile().board;
    const current = platformReview?.source === codeInput.value;
    const analysis = current ? platformReview.analysis : codeInput.value.trim() && !workspaceAdaptation && !activeImport() ?
      platformDetection.fromSource(codeInput.value) : undefined;
    if (!current && analysis && !workspaceAdaptation) workspaceOrigin = originFromAnalysis(analysis);
    platformReview = { mode: 'manual', source: codeInput.value, analysis };
    const archive=activeImport();
    refreshActiveNativeWorkspace(archive,activePackageBlock ?? archive?.blocks[0]?.key);
    renderPlatformReport();
    if (importCodeView.value === 'generation') renderImportCodeView();
    if (remoteXYMode) {
      parsedSource = null;
      remoteXYMode = false;
      remoteXYPreview = null;
      showRemoteXYEeprom(null);
      setStatus('Версия Core изменена. Повторите парсинг RemoteXY (поддерживается 2.0.17).', true);
      return;
    }
    renderImportInfo();
    conditionEditor.refresh();
    if (parsedSource && parsedSource === codeInput.value) {
      if (state.nativeContainerPlan?.activeGeneration) btnCheckEsp32.click();
      else {
        const checks=runChecks(codeInput.value,state);
        showEsp32Diagnostics(checks,codeInput.value);
        setStatus('Целевая версия '+coreLabel(': ')+'. Ошибок: '+checks.errors.length,checks.errors.length>0);
      }
    } else {
      diagnosticsEl.textContent = '';
      diagnosticsEl.hidden = true;
      setStatus('Целевая версия ' + coreLabel(': ') + '. Нажмите «Парсить код» для проверки.');
    }
  }
  coreSelect.addEventListener('change', targetSelectionChanged);
  stm32Group.addEventListener('change', targetSelectionChanged);
  exportMode.addEventListener('change', () => { renderDirectFormat(); if (parsedSource === codeInput.value) refreshQuickDiagnostics(); });

  btnClear.addEventListener('click', function () {
    exportMode.value = 'professional';
    fullEditSession = undefined;
    libraryReplacementControls.invalidate();
    ++sourceLoad;
    closeUbiPicker();
    closeAdaptationPreview();
    resetQuickFix();
    for (const id of ['adaptationDirection', 'adaptationChanges', 'adaptationIssues', 'adaptationStatus',
      'quickFixReasons', 'quickFixChanges', 'quickFixStatus']) element(id).replaceChildren();
    fileIno.value = '';
    fileUbi.value = '';
    if (activeImport()) {
      packageProject = null;
      activePackageBlock = null;
      editingPackageScope = false;
      singleWorkspace = null;
      parkedPackage = null;
      showWorkspace({ ...emptyWorkspace(), name: '', core: getCoreVersion() });
      modalEditBody.replaceChildren();
      packageEditor.refresh();
      conditionEditor.refresh();
      setStatus('Очищено');
      return;
    }
    if (parkedPackage?.project.reverseImport) {
      parkedPackage = null;
    }
    if (!packageProject) workspaceImport = undefined;
    workspaceExportIdentity = undefined;
    codeInput.value = '';
    window.ino2ubiEditorUI?.refresh(true);
    platformReview = undefined;
    workspaceOrigin = {};
    workspaceAdaptation = undefined;
    renderPlatformReport();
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
    renderImportInfo();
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

  function renderImportInfo() {
    const archive = activeImport();
    const panel = element('ubiImportInfo');
    panel.hidden = !archive;
    const messages = element('ubiImportMessages');
    const details = element('ubiTechnicalMessages');
    const restriction = element('ubiExportRestriction');
    const files = element('ubiAttachment');
    messages.replaceChildren();
    details.replaceChildren();
    restriction.hidden = true;
    restriction.textContent = '';
    files.replaceChildren();
    const native = window.ino2ubiNativePackage.inspect(archive);
    const full = isFullEdit();
    const detached = full && !archive;
    element('fullEditTools').hidden = !detached;
    element('btnFullFixConfig').hidden = !detached || !/^\s*\/\/ INO2UBI_FIXED\s+/m.test(codeInput.value);
    const add = element('btnFullAddVariable');
    add.hidden = !archive && !detached;
    add.title = detached ? '' : independentEditRestriction(archive);
    add.disabled = !detached && Boolean(add.title);
    renderFullEditReview();
    renderImportCodeView(native, archive);
    const protectedFields = native?.mode === 'professional' || native?.mode === 'opaque';
    blockName.readOnly = protectedFields;
    codeInput.readOnly = native?.mode === 'opaque' || Boolean(native?.baseline &&
      (archive.physicalPinEdits?.length || archive.specialArrayEdits?.length || archive.nativeFragmentEdits?.length ||
        window.ino2ubiNativePackage.physicalPinArchive(native.result) ||
        window.ino2ubiNativePackage.specialArrayArchive(native.result)));
    codeInput.title = codeInput.readOnly ? (native?.mode === 'opaque' ? 'Каталог содержит защищённые нативные элементы.' :
      'Реконструированный код связан с нативными пинами, массивами или правками фрагментов. Используйте доступные операции в соответствующем редакторе.') : '';
    const editableSettings = native?.mode === 'professional' && !editingPackageScope &&
      Boolean(professionalRoleContext(currentPackage()) || canIndependentEdit(archive));
    blockDesc.readOnly = protectedFields && !editableSettings;
    blockDesc.title = blockDesc.readOnly ? 'Описание защищённой или связанной структуры доступно только для чтения.' : '';
    enableInput.disabled = allowMultipleInstances.disabled = protectedFields && !editableSettings;
    enableInput.title = allowMultipleInstances.title = enableInput.disabled ?
      'Настройки защищённой или связанной структуры доступны только для чтения.' : '';
    const nativeCatalogue = native?.baseline && native.result.tree.type === 'BlocksLibraryGroup' &&
      archive.blocks.length === native.result.blocks.length;
    const roleCopy = packageProject?.roleReconstruction === true;
    btnGenerate.textContent = roleCopy ? 'Сгенерировать новый Professional .ubi' : nativeCatalogue ? 'Экспортировать полный пакет .ubl' : native?.baseline && archive.scopedBasic ?
      'Экспортировать исходный тип блока .ubi' :
      (native?.baseline ? 'Экспортировать Code Professional .ubi' : 'Сгенерировать Code Professional .ubi');
    element('btnExportUbiSelection').hidden = !(native?.mode === 'professional' && nativeCatalogue);
    formatHelp.textContent = native?.mode === 'opaque' ? 'Полный каталог сохраняется без изменений, включая пропущенные FBD.' : nativeCatalogue ? 'Полный пакет .ubl сохраняет варианты и межблочные зависимости.' :
      native?.baseline && archive.scopedBasic ? 'Нативный блок Basic сохраняется в .ubi.' :
        'Code Professional сохраняется в .ubi. Проверьте результат в FLProg.';
    renderDirectFormat();
    if (!archive) return;
    element('ubiImportSummary').textContent = 'Реконструкция из UBI/UBL · ' + archive.filename;
    element('btnDownloadUbiSource').textContent = archive.scopedBasic || archive.scopedProfessional ?
      'Скачать исходник выбранного блока или пакета' : 'Скачать исходный UBI/UBL';
    const names = new Map((archive.blocks || []).map(block => [block.key, block.name]));
    const blockers = native?.baseline ? window.ino2ubiNativePackage.remaining(archive) : archive.blockers;
    const labels = [
      ...blockers, ...archive.notices,
      ...archive.links.map(link => (names.get(link.from) || link.from) + ' → ' +
        link.targets.map(key => names.get(key) || key).join(', ') + ' · ' + link.symbol + '()'),
      ...archive.headers.map(header => '#include · ' + header)
    ];
    if (native?.required && !native.baseline && native.result.tree?.type === 'BlocksLibraryGroup' &&
        archive.blocks.length < native.result.blocks.length)
      labels.unshift('Чтобы сохранить зависимости и вложения, откройте исходный UBL и выберите полный пакет.');
    let standaloneLibraryTransfer = false;
    if (!packageProject && native?.required && !native.baseline) {
      try { standaloneLibraryTransfer = reverseProject.archiveLibraries(archive, native.result).length > 0; }
      catch (_) { /* Leave the existing restriction visible. */ }
    }
    if (roleCopy) {
      const li = document.createElement('li');
      li.textContent = 'Вкладка нативного кода и скачивание исходника показывают оригинал.';
      messages.appendChild(li);
    }
    if (blockers.length || (native?.required && !native.baseline && !standaloneLibraryTransfer)) {
      const message = blockers[0] || labels[0] || 'Нужен полный проверенный пакет.';
      restriction.textContent = briefImportRestriction('Экспорт ограничен. ' + message);
      restriction.hidden = false;
      const li = document.createElement('li');
      li.textContent = restriction.textContent;
      messages.appendChild(li);
    }
    for (const label of labels) {
      const li = document.createElement('li');
      li.textContent = label;
      details.appendChild(li);
    }
    element('ubiAttachments').hidden = !archive.files.length;
    element('ubiAttachmentSummary').textContent = 'Вложенные файлы (' + archive.files.length + ')';
    files.replaceChildren(...archive.files.map(file => new Option(file.path?.trim() || 'SIXX ' + file.key, String(file.key))));
  }

  function isFullEdit(source = codeInput.value) {
    return /^\s*\/\/ INO2UBI_FULL_COPY\s*$/m.test(source);
  }

  function fullEditReviews(source) {
    const warnings = [], errors = [];
    for (const match of source.matchAll(/^\s*\/\/ INO2UBI_(CONFIRM|REVIEW):\s*(.+)$/gm)) {
      // Older copies used REVIEW for these two explicitly reviewable changes.
      const permissible = /^Выход \w+: выражение при чтении заменено вычислением в конце loop; проверьте момент обновления\.$/.test(match[2]) ||
        /^Контакт \w+: повторяющаяся подпись «.+» уточнена как «.+»\.$/.test(match[2]);
      (permissible ? warnings : errors).push(match[2]);
    }
    return {warnings,errors};
  }

  function fullEditReviewSignature(source, parsed) {
    const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value==='object' ?
      Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined && key!=='position').map(key=>[key,stable(value[key])])) : value;
    const fields = ['variables','functions','defines','conditions','codeParts','visibilityGroups','commonCode','physicalPins','specialArrays','nativeOutputBindings'];
    return JSON.stringify([source,stable(Object.fromEntries(fields.map(field=>[field,parsed[field]])))]);
  }

  function renderFullEditReview() {
    const source=codeInput.value, {warnings}=fullEditReviews(source);
    const panel=element('fullEditReview'), present=isFullEdit(source) && !activeImport() && warnings.length>0;
    const confirmed=present && state.fullEditConfirmation===fullEditReviewSignature(source,state);
    panel.hidden=!present;
    element('btnFullConfirmReview').hidden=!present || confirmed;
    element('fullEditReviewSummary').textContent=confirmed?'Предупреждения преобразования подтверждены':'Предупреждения преобразования требуют проверки';
    element('fullEditReviewList').replaceChildren(...warnings.map(warning=>{ const li=document.createElement('li');li.textContent=warning;return li; }));
    if (present && !confirmed) panel.open=true;
  }

  element('btnFullConfirmReview').addEventListener('click',()=>{
    const source=codeInput.value;
    if (!isFullEdit(source) || activeImport() || parsedSource!==source || !fullEditReviews(source).warnings.length) {
      setStatus('Сначала разберите код независимой копии.',true);return;
    }
    state={...state,fullEditConfirmation:fullEditReviewSignature(source,state)};
    renderFullEditReview();
    setStatus('Предупреждения подтверждены для текущего кода. Неразрешённые ошибки по-прежнему проверяются перед экспортом.');
  });

  function fullEditIssues(source, parsed) {
    if (!isFullEdit(source)) return [];
    const {warnings,errors} = fullEditReviews(source);
    const issues = [...new Set([...errors,...reverseProject.reconstructionIssues(source)])];
    if (warnings.length && parsed.fullEditConfirmation !== fullEditReviewSignature(source,parsed))
      issues.push('Проверьте предупреждения преобразования и подтвердите их в интерфейсе.');
    for (const match of source.matchAll(/^\s*\/\/ INO2UBI_REMOVED\s+(\w+)\s*$/gm)) {
      if (!parsed.variables[match[1]] && cppTokens(source).some(token=>token.text===match[1]))
        issues.push('Удалено объявление «' + match[1] + '», но в алгоритме остались обращения.');
    }
    for (const match of source.matchAll(/^\s*\/\/ INO2UBI_FIXED\s+(.+)$/gm)) {
      try {
        const fixed = JSON.parse(match[1]), info = parsed.variables[fixed.name];
        if (info?.role !== 'parameter' || (fixed.type && info.type !== fixed.type) || window.ino2ubiProfessional.validateParameterDefault(fixed.name,info) !==
            window.ino2ubiProfessional.validateParameterDefault(fixed.name,{...info,default:fixed.default}))
          issues.push('Параметр «' + fixed.name + '» управляет выбранной статической конфигурацией. Адаптируйте объявления, ветви и обращения вручную, затем удалите его метку INO2UBI_FIXED. ' + (fixed.locations || []).join(' · '));
        else issues.push('Параметр «' + fixed.name + '» управляет выбранной статической конфигурацией. Закрепите его как константу кнопкой «Зафиксировать выбранную конфигурацию» либо вручную адаптируйте все варианты. ' + (fixed.locations || []).join(' · '));
      } catch (_) { issues.push('Проверьте метку статической конфигурации ' + match[1]); }
    }
    for (const declaration of [...(parsed.static_declarations || []),...(parsed.extra_declarations || [])]) {
      const tokens = cppTokens(declaration);
      for (const [index,token] of tokens.entries()) {
        if (!['input','output'].includes(parsed.variables[token.text]?.role)) continue;
        if ((tokens[index-1]?.text==='[' && tokens[index+1]?.text===']') ||
            (['<',','].includes(tokens[index-1]?.text) && tokens[index+1]?.text==='>'))
          issues.push('Контакт «' + token.text + '» требует константу в объявлении: ' + declaration);
      }
    }
    return issues;
  }

  function canIndependentEdit(archive = activeImport()) {
    return !independentEditRestriction(archive);
  }

  function independentEditRestriction(archive = activeImport()) {
    if (!archive) return 'Нет импортированного блока.';
    if (editingPackageScope) return 'Выбрана общая область контейнера.';
    if (remoteXYMode) return 'Интерфейс задан структурой RemoteXY.';
    const writer = window.ino2ubiNativePackage, native = writer.inspect(archive);
    if (!native) return 'Не удалось проверить нативную структуру блока.';
    if (archive.links.length || archive.linkedScope)
      return 'Блок связан с другими блоками; сохранение зависимостей при независимом редактировании не подтверждено.';
    if (native.result.blocks.length !== 1) return 'Выберите отдельный независимый блок из контейнера.';
    if (archive.files.length)
      return 'Независимая реконструкция не подтверждает перенос встроенных библиотек. Допустимые правки выполняются с сохранением исходного архива.';
    if (writer.independentCopy(archive)) return '';
    if (native.result.dependencies.length)
      return 'Перенос межблочных зависимостей в независимый блок не подтверждён.';
    if (!native.required && !archive.blockers.length && !native.result.opaqueBlocks?.length) return '';
    if (archive.blockers.length) return archive.blockers[0];
    if (native.result.blocks[0].settings.isReadOnly || native.result.tree.shared?.settings?.isReadOnly)
      return 'Исходная структура блока защищена от редактирования.';
    return 'Нативные элементы или вложения нельзя безопасно перенести в независимый блок.';
  }

  function prepareIndependentEdit(current = captureWorkspace()) {
    const archive = activeImport(), native = window.ino2ubiNativePackage.inspect(archive);
    const restriction = independentEditRestriction(archive);
    if (restriction || !native) throw new Error(restriction || 'Выберите отдельный независимый блок.');
    const original = packageProject ? currentPackage(current) : null;
    if (current.parsedSource !== current.source) throw new Error('Сначала разберите и сохраните изменения нативного блока.');
    let source = current.source, parameterSettings = {};
    if (native.result.format === 'professional') {
      const exported = original?.roleReconstruction ? buildProfessionalRoleCopy(original) : original ?
        native.baseline ? window.ino2ubiNativePackage.build(original,native) : buildPackage(original,{exporting:true}) : null;
      const bytes = exported ? exported.bytes || window.ino2ubiProfessional.utf16le(exported.xml) : native.result.source.bytes;
      const result = window.ino2ubiReverseParser.parse(bytes);
      const block = result.blocks[0];
      const configuration = Object.fromEntries((archive.generationPreviewConfig || []).filter(entry=>entry.blockKey===(activePackageBlock ?? archive.blocks[0]?.key))
        .map(entry=>[result.graph.byId.get(native.result.graph.nodes[entry.parameterKey]?.id),entry.value]));
      const projected = reverseProject.generationPreview(result,block.key,current,configuration,getProfile().board,
        archive.physicalPinProjection === true,true,true,true,true,true,true);
      if (!projected) throw new Error('Не удалось реконструировать независимый блок.');
      source = projected.source;
      parameterSettings = projected.parameterSettings || {};
      if (archive.physicalPinEdits?.length || archive.specialArrayEdits?.length)
        source += '\n// INO2UBI_REVIEW: Восстановите специальные нативные привязки в коде копии.\n';
    } else source = '// INO2UBI_FULL_COPY\n' + reverseProject.releaseGeneratedLocals(source);
    const incomplete = reverseProject.reconstructionIssues(source);
    if (incomplete.length) throw new Error('Независимое редактирование недоступно: ' + incomplete.join(' '));
    const parsed = native.result.format === 'legacy' ? reconcileSketch(source,current.source,current.state,true,true).draft : window.parseArduinoCode(source);
    for (const [name,info] of Object.entries(parsed.variables)) {
      if (info.role==='parameter' && parameterSettings[name]) Object.assign(info,parameterSettings[name]);
      const previous = current.state.variables[name];
      if (previous && previous.role === info.role) {
        if (native.result.format !== 'professional') info.alias = previous.alias ?? info.alias;
        info.description = previous.description ?? info.description;
      }
    }
    const {reverseImport: discarded, adaptation, ...settings} = current;
    const exportMode = native.result.format === 'legacy' && getProfile().board === 'STM32F103' ? 'basic' : 'professional';
    // The expanded Professional projection already includes the native En
    // gate. The portable INO projection retains the separate editor checkbox.
    const portable = current.state.nativeGenerationProjection || current.state.nativeContainerPlan?.complete;
    const en = Boolean(current.en && (native.result.format === 'legacy' || portable));
    const copy = {...settings,exportMode,source,parsedSource:source,state:parsed, name:current.name,en,multiple:current.multiple,
      exportIdentity:original?.exportIdentity || current.exportIdentity || window.ino2ubiNativePackage.newExportIdentity(native.result,archive.exportReserved)};
    return {archive:archive.original,project:original,activeId:activePackageBlock,workspace:current,copy};
  }

  function beginIndependentEdit(session) {
    fullEditSession = session;
    if (packageProject) leavePackageMode(session.copy); else showWorkspace(session.copy);
  }

  function projectCodeEdit(before, after, projected) {
    const originalTokens = cppTokens(before).map(token=>token.text);
    const projectedTokens = cppTokens(projected).map(token=>token.text);
    if (originalTokens.length !== projectedTokens.length ||
        originalTokens.some((token,index)=>token !== projectedTokens[index])) return null;
    let start = 0, end = before.length, nextEnd = after.length;
    while (start < end && start < nextEnd && before[start] === after[start]) start++;
    while (end > start && nextEnd > start && before[end-1] === after[nextEnd-1]) { end--; nextEnd--; }
    // Transfer only an edit whose complete surrounding source lines occur once
    // in the independent projection. UUID or scope changes require native editing.
    const lineStart = before.lastIndexOf('\n',start-1)+1;
    const newline = before.indexOf('\n',end);
    const lineEnd = newline < 0 ? before.length : newline+1;
    const context = before.slice(lineStart,lineEnd);
    const at = projected.indexOf(context);
    if (!context.trim() || at < 0 || projected.indexOf(context,at+1) >= 0) return null;
    return projected.slice(0,at) + after.slice(lineStart,nextEnd+lineEnd-end) + projected.slice(at+context.length);
  }

  function projectConditionEdit(previous, draft, projected) {
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    const result = {...projected,variables:{...projected.variables}};
    const fields = new Set(['conditions','codeParts','defines','visibilityGroups','autoCommonCode','commonCode']);
    for (const key of new Set([...Object.keys(previous),...Object.keys(draft)])) {
      if (same(previous[key],draft[key])) continue;
      if (key === 'variables') {
        for (const [name,before] of Object.entries(previous.variables)) {
          const after = draft.variables[name];
          if (same(before,after)) continue;
          const target = projected.variables[name];
          if (!after || target?.role !== before.role || target.type !== before.type ||
              !same({...before,condition:null,conditionType:null},{...after,condition:null,conditionType:null}) ||
              target.condition !== before.condition || (target.conditionType || 'none') !== (before.conditionType || 'none')) return null;
          result.variables[name] = {...target,condition:after.condition,conditionType:after.conditionType};
        }
      } else {
        if (!fields.has(key) || !same(previous[key],projected[key])) return null;
        result[key] = draft[key];
      }
    }
    return result;
  }

  function rollbackIndependentEdit(session) {
    if (session.project) openPackageFile(session.project,session.activeId,{saved:true});
    else showWorkspace(session.workspace);
    fullEditSession = undefined;
  }

  // Opening or cancelling an edit must preserve byte-exact native export.
  function independentModal(session, open) {
    beginIndependentEdit(session);
    try { open(); }
    catch (error) { rollbackIndependentEdit(session); throw error; }
    const save = modalSave.onclick;
    const cancel = modalCancel.onclick;
    modalSave.onclick = function () {
      save();
      if (modalEdit.hidden && state === session.copy.state && codeInput.value === session.copy.source)
        rollbackIndependentEdit(session);
    };
    modalCancel.onclick = function () {
      cancel();
      rollbackIndependentEdit(session);
    };
  }

  element('btnFullFixConfig').addEventListener('click', () => {
    try {
      if (!isFullEdit() || activeImport() || parsedSource !== codeInput.value) throw new Error('Сначала разберите код копии.');
      const source = fullSourceWithFunctionEdits();
      const parsed = window.parseArduinoCode(source), edits = [];
      const previous = {...state,variables:{...state.variables}};
      for (const match of source.matchAll(/^\s*\/\/ INO2UBI_FIXED\s+(.+)$/gm)) {
        const fixed = JSON.parse(match[1]), info=state.variables[fixed.name];
        if (info?.role !== 'parameter' || info.type !== fixed.type ||
            window.ino2ubiProfessional.validateParameterDefault(fixed.name,info) !==
            window.ino2ubiProfessional.validateParameterDefault(fixed.name,{...info,default:fixed.default}))
          throw new Error('Параметр «' + fixed.name + '» уже изменён. Адаптируйте его зависимости вручную или восстановите выбранное значение.');
        const position=parsed.variables[fixed.name]?.position;
        const start=source.lastIndexOf('\n',position-1)+1;
        const end=source.indexOf('\n',position);
        if (end < 0 || Object.keys(window.parseArduinoCode(source.slice(start,end)).variables).length !== 1)
          throw new Error('Измените объявление «' + fixed.name + '» вручную.');
        edits.push({start,end,text:'const '+info.type+' '+fixed.name+' = '+fixed.default+'; // Зафиксировано: '+String(info.alias || fixed.name).replace(/[\r\n]+/g,' ')});
        delete previous.variables[fixed.name];
      }
      if (!edits.length) return;
      let code=source;
      for (const edit of edits.sort((a,b)=>b.start-a.start)) code=code.slice(0,edit.start)+edit.text+code.slice(edit.end);
      code=code.replace(/^\s*\/\/ INO2UBI_FIXED\s+.+$/gm,'');
      const {draft}=reconcileSketch(code,parsedSource,previous);
      showWorkspace({...captureWorkspace(),source:code,parsedSource:code,state:draft});
      setStatus('Выбранные статические параметры закреплены константами и исключены из интерфейса нового UBI.');
    } catch (error) { setStatus(error.message,true); }
  });

  element('btnDownloadUbiSource').addEventListener('click', () => {
    const archive = activeImport();
    if (!archive) return;
    try {
      const scoped = archive.scopedBasic || archive.scopedProfessional;
      const filename = scoped ? packageProject.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') +
        (window.ino2ubiNativePackage.inspect(archive).result.tree.type === 'BlocksLibraryGroup' ? '.ubl' : '.ubi') :
        archive.filename.split(/[\\/]/).pop() || 'block.ubi';
      downloadBlob(new Blob([reverseProject.decode(archive.original)]), filename);
    } catch (error) { setStatus('Ошибка чтения исходного UBI/UBL: ' + error.message, true); }
  });
  element('btnDownloadUbiAttachment').addEventListener('click', () => {
    const archive = activeImport();
    const file = archive?.files.find(entry => String(entry.key) === element('ubiAttachment').value);
    if (!file) return;
    try {
      const result = window.ino2ubiReverseParser.parse(reverseProject.decode(archive.original));
      const node = result.graph?.nodes[file.key];
      if (node?.type !== 'ByteArray' || !/^(?:[\da-f]{2})*$/i.test(node.text)) throw new Error('Вложение повреждено.');
      const bytes = Uint8Array.from(node.text.match(/../g) || [], hex => Number.parseInt(hex, 16));
      downloadBlob(new Blob([bytes]), file.path.split(/[\\/]/).pop() || 'library-file');
    } catch (error) { setStatus('Ошибка чтения библиотеки: ' + error.message, true); }
  });

  function snapshotProject() {
    const project = compat.makeProject(codeInput.value, state, {
      blockName: blockName.value, blockDescription: blockDesc.value, enableInput: enableInput.checked, allowMultipleInstances: allowMultipleInstances.checked,
      remoteXYEepromOffset: remoteXYMode && remoteXYEepromOffset ? remoteXYEepromOffset.value : '0',
      remoteXYBidirectional: !!(remoteXYBidirectional && remoteXYBidirectional.checked),
      parsedSource: packageProject ? undefined : parsedSource,
      activeBlockId: packageProject ? activePackageBlock : undefined,
      ...currentOrigin(),
      exportMode: directBasic() ? 'basic' : 'professional', targetProfile: getProfile().id, ...compat.targetGroupSettings(getProfile())
    });
    if (packageProject) {
      const pkg = currentPackage();
      function persistentNodes(nodes) {
        return nodes.map(node => {
          if (tree.isFolder(node)) return { ...node, blocks: persistentNodes(node.blocks) };
          const { platformReview, ...workspace } = node.workspace;
          return { ...node, workspace };
        });
      }
      project.package = { ...pkg, blocks: persistentNodes(pkg.blocks) };
    }
    else {
      if (workspaceImport) project.reverseImport = workspaceImport;
      if (workspaceAdaptation) project.adaptation = workspaceAdaptation;
      if (workspaceExportIdentity) project.exportIdentity = workspaceExportIdentity;
    }
    return project;
  }

  btnSaveProject.addEventListener('click', function () {
    // An exportable edited project saved before its first download already
    // receives the same allocated identities as subsequent exports. Invalid
    // drafts remain saveable, as before.
    if (activeImport() || workspaceExportIdentity || packageProject?.exportIdentity || isFullEdit()) {
      try { if (!unchangedPublication()) preparePublishedExport(buildExport()); } catch (_) { /* Save the draft, with any previous identity. */ }
    }
    const project = snapshotProject();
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

  // Imported contacts keep their C++ keys; display the same label as FLProg.
  function variableDisplayName(name, info) {
    if (activeImport() && ['input', 'output'].includes(info.role) &&
        typeof info.alias === 'string' && info.alias.trim()) return info.alias;
    return info.name || name;
  }

  function renderVariables({ keepCandidates = false } = {}) {
    closePhysicalPinEditor();
    closeSpecialArrayEditor();
    if (!keepCandidates) closeParameterCandidates();
    conditionEditor.refresh();
    varBody.innerHTML = '';
    var vars = state.variables || {};
    var defines = state.defines || [];
    Object.keys(vars).forEach(function (name) {
      var info = vars[name];
      const binding = Array.isArray(state.nativeOutputBindings) ? state.nativeOutputBindings.find(item=>item?.name===name) : undefined;
      const value = binding ? binding.expression ?? binding.nativeExpression : info.default;
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + escapeHtml(variableDisplayName(name, info)) + '</td><td>' + escapeHtml(info.type || '') + '</td><td>' + escapeHtml(info.role || 'variable') + '</td><td>' + escapeHtml(info.alias ?? name) + '</td><td>' + escapeHtml(value != null ? String(value) : '') + '</td>';
      if (binding) tr.title = 'Нативный выход по выражению · ' + (binding.reason ||
        (binding.status==='active' ? binding.accessor + '() · чтение по соединению' : 'условие: ' + (binding.condition || binding.conditionType)));
      tr.dataset.type = 'variable';
      tr.dataset.key = name;
      // При повторном открытии берём актуальное состояние переменной из state, а не захваченное в замыкании
      tr.addEventListener('dblclick', function () {
        if (binding) { setStatus('Нативная привязка выхода доступна для просмотра.'); return; }
        const current = state.variables[name];
        if (current.role === 'parameter' && state.remoteXYUser?.variables[name])
          editDeclaredParameter(name, current, false);
        else openEditVariable(name, current, tr);
      });
      const properties = tr.insertCell();
      if (info.role === 'parameter' && (!remoteXYMode || state.remoteXYUser?.variables[name]?.role === 'parameter'))
        addParameterPropertiesButton(properties, name, () => {
          if (!editingPackageScope && packageProject && window.ino2ubiNativePackage.independentInterface(activeImport()) &&
              !professionalRoleContext(currentPackage())) openEditVariable(name, state.variables[name], tr);
          else editDeclaredParameter(name, state.variables[name], false);
        });
      varBody.appendChild(tr);
    });
    const archive = activeImport();
    const nativePins = window.ino2ubiNativePackage.inspect(archive);
    const block = nativePins?.result.blocks.find(item => item.key === (activePackageBlock ?? archive.blocks[0]?.key));
    const canEdit = !editingPackageScope && !remoteXYMode && (archive ?
      nativePins.result.format === 'professional' && Boolean(block?.sixxId) && !block.settings.isReadOnly &&
        (!nativePins.baseline || nativePins.mode === 'professional') : parsedSource !== null);
    const addPin = element('btnAddPhysicalPin');
    addPin.disabled = !canEdit;
    addPin.title = canEdit ? '' : 'Сначала разберите скетч или выберите редактируемый экземпляр Professional.';
    const addArray = element('btnAddSpecialArray');
    addArray.disabled = !canEdit;
    addArray.title = addPin.title;
    function pinRow(pin, filters, editable) {
      const row = document.createElement('tr');
      row.dataset.type = 'physical-pin';
      row.dataset.key = pin.binding ?? pin.sixxId ?? '';
      for (const value of [pin.name, 'Физический пин', 'parameter', pin.name,
        'Выбирается во FLProg', (filters || 'Без фильтра') + (editable ? '' : ' · Только чтение')]) {
        row.insertCell().textContent = value ?? '';
      }
      row.title = [pin.binding, pin.description?.text, pin.folders?.join(' / '), pin.conditionType].filter(Boolean).join(' · ');
      if (editable) addParameterPropertiesButton(row.cells[5], pin.name, () => openPhysicalPinEditor(pin));
      varBody.appendChild(row);
    }
    if (nativePins?.baseline && window.ino2ubiNativePackage.physicalPinArchive(nativePins.result)) {
      for (const pin of reverseProject.physicalPins(nativePins.result, activePackageBlock, editingPackageScope)) {
        const editIndex = archive.physicalPinEdits?.findIndex(edit => edit.blockId === block?.sixxId && edit.pinId === pin.sixxId);
        const pending = editIndex >= 0 ? { name: archive.physicalPinEdits[editIndex].name, editIndex } : {};
        const filters = pin.filters.map(filter => filter.type === window.ino2ubiProfessional.digitalInputCharacteristic ?
          'Цифровой вход' : filter.type).join(', ');
        pinRow({ ...pin, ...pending }, filters, canEdit && pin.scope === 'instance' && Boolean(pin.sixxId));
      }
    }
    if (block && !editingPackageScope) {
      archive.physicalPinEdits?.forEach((edit, editIndex) => {
        if (edit.blockId === block.sixxId && edit.pinId === undefined) pinRow({ ...edit, editIndex }, 'Цифровой вход', canEdit);
      });
    }
    if (!archive) for (const pin of state.physicalPins || []) pinRow(pin, 'Цифровой вход', canEdit);
    function arrayRow(array, editable) {
      const row = varBody.insertRow();
      row.dataset.type = 'special-array';
      row.dataset.key = array.sixxId ?? array.binding ?? '';
      const types = array.elementTypes?.map(type => type.replace(/DataType$/, '')) ?? [array.filter];
      for (const label of [array.name, 'Специальный массив', 'parameter', array.name, 'Привязка в проекте FLProg'])
        row.insertCell().textContent = label ?? '';
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = (types.join(', ') || 'Тип задаётся во FLProg') + (editable ? '' : ' · Только чтение');
      details.append(summary);
      const lines = [array.binding, array.description?.text, array.folders?.join(' / '),
        array.conditionType && array.conditionType !== 'none' ?
          'Условие: ' + [array.conditionName, array.conditionType].filter(Boolean).join(' · ') : '',
        ...(array.filters || []).map(filter => [filter.type, filter.value].filter(value => value != null).join(' · ')),
        ...(array.nativeProperties || []).map(property => [property.name, property.target?.type,
          typeof property.value === 'string' ? property.value.slice(0, 300) : property.value].filter(value => value != null).join(' · '))];
      for (const line of lines.filter(Boolean)) {
        const item = document.createElement('div');
        item.textContent = line;
        details.append(item);
      }
      const cell = row.insertCell();
      cell.append(details);
      if (editable) addParameterPropertiesButton(cell, array.name, () => openSpecialArrayEditor(array));
    }
    if (nativePins?.baseline && window.ino2ubiNativePackage.specialArrayArchive(nativePins.result)) {
      for (const array of reverseProject.specialArrays(nativePins.result, activePackageBlock, editingPackageScope)) {
        const editIndex = archive.specialArrayEdits?.findIndex(edit => edit.blockId === block?.sixxId && edit.arrayId === array.sixxId);
        const pending = editIndex >= 0 ? { name: archive.specialArrayEdits[editIndex].name, editIndex } : {};
        arrayRow({ ...array, ...pending }, canEdit && ['instance', 'block-common'].includes(array.scope) && Boolean(array.sixxId));
      }
    }
    if (block && !editingPackageScope) archive.specialArrayEdits?.forEach((edit, editIndex) => {
      if (edit.blockId === block.sixxId && edit.arrayId === undefined) arrayRow({ ...edit, editIndex }, canEdit);
    });
    if (!archive) for (const array of state.specialArrays || []) arrayRow(array, canEdit);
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
    if (options.professionalRoleCopy) {
      packageProject = options.professionalRoleCopy;
      state = nextState;
      renderImportInfo();
    } else state = nextState;
    renderVariables();
    renderFullEditReview();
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
    if (state.fullEditConfirmation && codeInput.value!==parsedSource) delete state.fullEditConfirmation;
    renderFullEditReview();
    resetQuickFix();
    libraryReplacementControls.invalidate();
    diagnosticsEl.querySelectorAll('[data-library-replacements], [data-replacement-report], [data-library-replacement-request]').forEach(item => item.remove());
    closeParameterCandidates();
    renderPlatformReport();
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
    if (!hasRemoteXY(code)) {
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
      analyzeEditorPlatform(code);
      assertCppSyntax(code);
    } catch (error) {
      showDiagnosticFailure(error, { source: code });
      return;
    }
    if (!activeImport() && packageProject && hasRemoteXY(code)) {
      setStatus('Скетч RemoteXY открывается в режиме одиночного блока.', true);
      return;
    }
    if (!activeImport() && !packageProject && parsedSource !== code) {
      exportMode.value = 'professional';
      renderDirectFormat();
    }
    // Dedicated RemoteXY parser: these generated sketches require a packed
    // GUI structure and FLProg-owned Wi-Fi, not ordinary #define processing.
    if (!activeImport() && hasRemoteXY(code)) {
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
        const native = packageProject && window.ino2ubiNativePackage.inspect(activeImport());
        if (native?.mode === 'professional') {
          try {
            buildPackage(currentPackage({ ...captureWorkspace(), parsedSource: code, state: draft }), { exporting: true });
          } catch (nativeError) {
            if (!canIndependentEdit()) throw nativeError;
            const session = prepareIndependentEdit({...captureWorkspace(),source:parsedSource});
            const source = projectCodeEdit(parsedSource,code,session.copy.source);
            if (source === null || fullEditIssues(session.copy.source,session.copy.state).length)
              throw new Error(nativeError.message + ' Независимая реконструкция отличается от редактируемого INO, перенос правок не подтверждён.');
            const next = reconcileSketch(source,session.copy.source,session.copy.state).draft;
            const workspace = {...session.copy,source,parsedSource:source,state:next};
            assertCppSyntax(source);
            buildStandalone(source,next,workspace);
            session.copy = workspace;
            beginIndependentEdit(session);
            setStatus('Код сохранён.');
            return;
          }
        } else if (validate || packageProject) buildProfessional(code, draft);
        state = draft;
        parsedSource = code;
        warnings = notices;
        if (leading_comment && !activeImport() && !isFullEdit(code)) {
          blockDesc.value = leading_comment;
          const extractedName = nameFromDescription(leading_comment);
          if (extractedName && !packageProject) blockName.value = extractedName;
        }
      }
      renderVariables();
      renderFunctions();
      renderFullEditReview();
      if (packageProject) packageEditor.refresh();
      var v = Object.keys(state.variables).length;
      var f = Object.keys(state.functions).length;
      var inc = (state.global_includes || []).length;
      var def = (state.defines || []).length;
      if (remoteXYMode && (allowMultipleInstances.checked || enableInput.checked || getCoreVersion() !== '2.0.17'))
        throw new Error('RemoteXY поддерживает один экземпляр, без En, только ESP32 Core 2.0.17.');
      const check = remoteXYMode ? remoteXYChecks(window.parseRemoteXYWiFi(code)) : runChecks(code, state);
      if (!packageProject && !check.errors.length && !activeImport()?.blockers.length) {
        const fragments = assertFragmentSyntax(state, {}, captureWorkspace());
        check.issues = mergeFragmentDiagnostics(check, fragments);
        buildStandalone(code, state);
      }
      renderPlatformCompatibility();
      showEsp32Diagnostics(check, code);
      setStatus('Найдено: переменных ' + v + ', функций ' + f + ', #include ' + inc + ', #define ' + def +
        '. Ошибок: ' + check.errors.length + (warnings.length ? '. ' + warnings.join(' ') : ''),
        check.errors.length > 0);
    } catch (e) {
      conditionEditor.refresh();
      showDiagnosticFailure(e, { source: code });
    }
  });

  // Interface edits are not native text patches. For a completely projected,
  // independent Professional block we can generate a NEW UBI using its INO
  // and role overrides. The original archive remains available for download.
  // Do not let this route bypass protection of linked or nonprojectable data.
  function isStandaloneProfessional(project) {
    const archive = project?.reverseImport;
    if (!archive || archive.scopedBasic || archive.scopedProfessional) return false;
    const native = window.ino2ubiNativePackage.inspect(archive);
    return native?.mode === 'professional' && native.result.tree.type === 'UserCodeMultiBlockBlockLibraryElement' &&
      native.result.blocks.length === 1 && !native.result.opaqueBlocks?.length &&
      project.blocks.length === 1 && Boolean(project.blocks[0]?.workspace);
  }

  function professionalRoleContext(project) {
    const archive = project?.reverseImport;
    if (!archive) return null;
    const writer = window.ino2ubiNativePackage;
    const native = writer.inspect(archive);
    if (native?.mode !== 'professional') return null;
    const { result, baseline } = native;
    const [node] = project.blocks || [];
    const base = baseline?.blocks[0];
    const block = result.blocks[0];
    if (!baseline || archive.standaloneCodeProjection !== true || archive.nestedProjection ||
        archive.scopedBasic || archive.scopedProfessional || archive.physicalPinProjection || archive.specialArrayProjection ||
        archive.physicalPinEdits?.length || archive.specialArrayEdits?.length || archive.nativeFragmentEdits?.length ||
        archive.files.length || archive.links.length || archive.blockers.length || writer.remaining(archive).length ||
        result.tree.type !== 'UserCodeMultiBlockBlockLibraryElement' || result.blocks.length !== 1 ||
        result.dependencies.length || result.opaqueBlocks?.length || result.diagnostics.length ||
        !node?.workspace || project.blocks.length !== 1 || baseline.blocks.length !== 1 || node.id !== base?.id ||
        block.settings.isReadOnly || result.tree.shared?.settings?.isReadOnly ||
        block.externalLibraryIds?.length || result.tree.shared?.externalLibraries?.length ||
        block.libraries?.length || block.instanceFolders?.length || block.outputs.some(item=>item.hasVariable===false) ||
        writer.physicalPinArchive(result) || writer.specialArrayArchive(result)) return null;
    const ws = base.workspace;
    if (ws.state.nativeMainFragments?.length !== block.code.fragments.length ||
        !block.code.fragments.every(part => ws.state.nativeMainFragments.includes(part.key)) ||
        ws.state.codeParts?.length || ws.state.conditions?.length || ws.state.nativeOutputBindings?.length || Object.keys(ws.state.commonCode || {}).length ||
        baseline.shared.codeParts?.length || baseline.shared.conditions?.length ||
        Object.keys(baseline.shared.variables || {}).length || Object.keys(baseline.shared.commonCode || {}).length) return null;
    return { native, baseline, base, node };
  }

  function buildProfessionalRoleCopy(project) {
    const context = professionalRoleContext(project);
    if (!context) throw new Error('Смена роли доступна только для полностью реконструированного независимого Professional UBI без защищённых данных и вложений.');
    const { native, baseline, base, node } = context;
    window.ino2ubiNativePackage.verifyProfessionalStructure(project, baseline);
    const ws = node.workspace, original = base.workspace;
    const same = (a, b) => {
      const ordered = value => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ?
        Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, ordered(value[key])])) : value;
      return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
    };
    if (ws.source !== original.source || ws.parsedSource !== ws.source || ws.name !== original.name ||
        typeof ws.description !== 'string' || typeof ws.en !== 'boolean' || typeof ws.multiple !== 'boolean' || ws.adaptation)
      throw new Error('Сохраните исходный реконструированный код Professional. В этом режиме изменяются только роли, описание и флажки блока.');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(ws.description))
      throw new Error('Описание содержит недопустимый для XML символ.');
    const { variables, ...rest } = ws.state;
    const { variables: before, ...beforeRest } = original.state;
    if (!same(rest, beforeRest) || !same(Object.keys(variables).sort(), Object.keys(before).sort()))
      throw new Error('В этом режиме разрешены только изменения входов и параметров, а не других частей нативного блока.');
    const editable = new Set(['role', 'alias', 'default', 'species', 'minimumValue', 'maximumValue', 'choices', 'checkboxText',
      'unit', 'scope', 'folder', 'description', 'descriptionFormat', 'isInsertWithoutBrackets', 'conditionType', 'condition']);
    const stable = info => Object.fromEntries(Object.entries(info).filter(([key]) => !editable.has(key)));
    for (const [name, info] of Object.entries(variables)) {
      const prior = before[name];
      if (same(info, prior)) continue;
      if (!editableVariableRoles.includes(prior.role) || !editableVariableRoles.includes(info.role) ||
          prior.candidateSourceType || !same(stable(info), stable(prior)) || info.condition || prior.condition ||
          (info.conditionType && info.conditionType !== 'none') || (prior.conditionType && prior.conditionType !== 'none') ||
          (name === 'En' && ws.en))
        throw new Error('Недопустимое изменение нативной переменной «' + name + '».');
      if (info.description !== prior.description && !(prior.role === 'parameter' && info.role !== 'parameter' && info.description === undefined) &&
          (info.role !== 'parameter' || typeof info.description !== 'string' ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(info.description)))
        throw new Error('Недопустимое описание параметра «' + name + '».');
      if (info.role!==prior.role) {
        const analysis=window.ino2ubiVariableRoles.analyzeEditable(original.source,original.state,name,{completeNative:true,manualNative:true});
        const allowed=analysis.result.variables.find(item=>item.scope==='global'&&item.name===name)?.categories[info.role];
        if (!allowed?.allowed) throw new Error(allowed?.reasons.join(' ')||'Категория нативной переменной не подтверждена.');
        if (info.role==='variable'&&info.default!=null&&
            window.ino2ubiVariableRoles.literalDefault(name,info.type,info.default)!==String(info.default).trim())
          throw new Error('Начальное значение внутренней переменной должно быть литералом C++.');
        const next=window.ino2ubiVariableRoles.analyzeEditable(ws.source,ws.state,name,{completeNative:true,manualNative:true});
        const confirmed=next.result.variables.find(item=>item.scope==='global'&&item.name===name)?.categories[info.role];
        if (!confirmed?.allowed) throw new Error(confirmed?.reasons.join(' ')||'Повторный анализ категории не завершён.');
      }
      if (info.role === 'parameter') window.ino2ubiProfessional.validateParameterDefault(name, info);
    }
    assertCppSyntax(ws.source);
    const checks = runChecks(ws.source, ws.state, ws);
    rejectChecks(ws.source, checks);
    const generated = buildStandalone(ws.source, ws.state, ws);
    if (!compat.inspectGeneratedXml(generated.xml).valid || generated.hpp)
      throw new Error('Не удалось сформировать новый независимый Professional UBI.');
    return { ...generated, extension: 'ubi', platformIssues: checks.issues || [],
      warnings: [...(generated.warnings || []), 'Создан новый UBI из реконструкции с изменёнными ролями, описанием или настройками; исходный нативный граф не изменён.'] };
  }

  function fullSourceWithFunctionEdits() {
    let source = codeInput.value;
    // Incorporate changes made in the existing function editor before rewriting declarations.
    const fresh = window.parseArduinoCode(source);
    const bodies = Object.entries(fresh.functions).filter(([key,fn])=>state.functions[key] && state.functions[key].body !== fn.body)
      .sort((a,b)=>b[1].bodyOpen-a[1].bodyOpen);
    for (const [key,fn] of bodies) source = source.slice(0,fn.bodyOpen+1) + state.functions[key].body + source.slice(fn.bodyOpen+1+fn.body.length);
    return source;
  }

  function commitFullVariable(name, info, changes, adding = false, deleting = false, validate = false) {
    if (parsedSource !== codeInput.value) throw new Error('Сначала разберите изменённый INO.');
    let source = fullSourceWithFunctionEdits();
    const parsed = window.parseArduinoCode(source);
    const proposed = changes.name;
    if (!deleting && (!/^[A-Za-z_]\w*$/.test(proposed) || (proposed !== name || adding) &&
        rootNameTaken(source,proposed))) throw new Error('Укажите свободный идентификатор C++.');
    let start = 0, end = 0, visibilityAnnotation = '';
    if (adding) {
      const first = Object.values(parsed.variables).filter(info=>info.position>=0).sort((a,b)=>a.position-b.position)[0];
      const includes = window.cppDirectives(source).filter(directive=>directive.kind==='include');
      start = first ? source.lastIndexOf('\n',first.position-1)+1 : includes.at(-1)?.end ?? 0;
      end = start;
    } else {
      const declaration = parsed.variables[name];
      if (!declaration) throw new Error('Объявление переменной отсутствует.');
      start = source.lastIndexOf('\n',declaration.position-1)+1;
      end = source.indexOf('\n',declaration.position);
      if (end < 0) end = source.length;
      const line = source.slice(start,end);
      // An isolated declaration cannot resolve its visible: controller.
      // Exclude only that annotation for the single-declaration check, then
      // retain it when editing the real, complete sketch.
      const comment = Array.from(window.cppLexemes(line)).find(token=>token.kind==='line');
      const visibility = comment && /\s*\|\s*visible\s*:[^\r\n]*?(?=\s*\|\s*(?:description|choices)\s*:|$)/i.exec(comment.text);
      let declarationLine = line;
      if (visibility) {
        visibilityAnnotation = visibility[0];
        const offset = comment.pos + visibility.index;
        declarationLine = line.slice(0,offset) + line.slice(offset+visibilityAnnotation.length);
      }
      if ((visibilityAnnotation || info.condition) && (deleting || proposed!==name || changes.role!==info.role || changes.type!==info.type))
        throw new Error('Сначала согласуйте условие видимости: изменение имени, типа, категории или удаление условного объявления не подтверждено.');
      const local = window.parseArduinoCode(declarationLine).variables;
      if (Object.keys(local).length !== 1 || !local[name])
        throw new Error('Объявление не является отдельной строкой. Измените его непосредственно в INO.');
    }
    if (!deleting && changes.role === 'parameter') {
      if (changes.type === 'String' && !/^"[\s\S]*"$/.test(changes.default || '')) changes.default = JSON.stringify(changes.default || '');
      window.ino2ubiProfessional.validateParameterDefault(proposed,changes);
    }
    const role = {input:'in',output:'out',parameter:'par'}[changes.role];
    const clean = value => String(value ?? '').replace(/[\r\n]+/g,' ').replace(/\|/g,'/');
    const line = deleting ? '' : changes.type + ' ' + proposed + (changes.default == null || changes.default === '' ? '' : ' = ' + changes.default) + ';' +
      (role ? ' // ' + role + ': ' + clean(changes.alias || proposed) + (changes.description ? ' | description: ' + clean(changes.description) : '') + visibilityAnnotation : '');
    const containerDeclaration=parsed.nativeContainerPlan?.complete && (adding || deleting ||
      name===proposed && changes.type===info.type && changes.role==='parameter' && info.role===changes.role);
    if (containerDeclaration && !adding && !deleting) validateRoleAlias(name,changes.role,changes.alias.trim()||name);
    source = containerDeclaration ? (adding ? reverseProject.addPortableContainerContact(source,proposed,line,start) :
      reverseProject.editPortableContainerDeclaration(source,name,deleting ? null :
        {role:changes.role,alias:clean(changes.alias || name),description:clean(changes.description),defaultValue:changes.default})) :
      source.slice(0,start) + (adding ? '\n'+line+'\n' : line) + source.slice(end);
    if (!adding && !deleting && proposed !== name) {
      const entries = {}, functions = window.parseFunctions(source,entries);
      for (const fn of [...Object.values(functions),...Object.values(entries)]) {
        const bindings = window.cppLocalBindings(fn.body,new Set([name]),new Set(fn.parsed_params.map(param=>param.name)));
        if (cppTokens(fn.body).some(token=>token.text===name && bindings.binding(name,token.pos)))
          throw new Error('Имя «' + name + '» перекрыто локальным объявлением в ' + fn.name + '. Переименуйте переменную вручную в INO.');
      }
      const tokens = cppTokens(source);
      for (let index=tokens.length-1;index>=0;index--) {
        const token=tokens[index];
        if (token.text===name && !['.','->','::'].includes(tokens[index-1]?.text))
          source=source.slice(0,token.pos)+proposed+source.slice(token.pos+name.length);
      }
    }
    if (deleting && cppTokens(source).some(token=>token.text===name))
      source+='\n// INO2UBI_REMOVED '+name+'\n';
    const previous = {...state,variables:{...state.variables}};
    if (!adding) delete previous.variables[name];
    const draft=containerDeclaration ? window.parseArduinoCode(source) : reconcileSketch(source,parsedSource,previous).draft;
    if (!deleting && !draft.variables[proposed]) throw new Error('Новое объявление не распознано. Измените его в INO.');
    if (!containerDeclaration && !adding && !deleting && info.role === 'parameter' && changes.role === 'parameter' && info.type === changes.type) {
      for (const field of ['species','minimumValue','maximumValue','choices','checkboxText','unit','scope','folder'])
        if (info[field] !== undefined) draft.variables[proposed][field]=info[field];
    }
    const workspace = {...captureWorkspace(),source,parsedSource:source,state:draft};
    if (validate || containerDeclaration) {
      assertCppSyntax(source);
      const issues = fullEditIssues(source,draft);
      if (issues.length) throw new Error(issues.join(' '));
      buildStandalone(source,draft,workspace);
    }
    showWorkspace(workspace);
    const issues = fullEditIssues(source,draft);
    setStatus(issues.length ? 'Изменение сохранено. Перед экспортом: ' + issues.join(' ') : 'Изменение сохранено.');
  }

  function rootNameTaken(source, name) {
    return cppTokens(source).some(token=>token.text===name);
  }

  element('btnFullAddVariable').addEventListener('click', () => {
    const add = () => {
      let name = 'newContact';
      while (rootNameTaken(codeInput.value,name)) name += '_';
      openEditVariable(name,{role:'input',type:'bool',alias:name,default:null,description:''},null,true);
    };
    try {
      if (activeImport()) independentModal(prepareIndependentEdit(),add);
      else if (isFullEdit()) add();
    } catch (error) { setStatus(error.message,true); }
  });

  const editableVariableRoles = ['input', 'output', 'parameter', 'variable'];

  function editableStandaloneImport(archive = activeImport()) {
    if (!archive||packageProject||editingPackageScope||archive.links.length||archive.linkedScope||
        archive.blockers.length||archive.physicalPinEdits?.length||archive.specialArrayEdits?.length||archive.nativeFragmentEdits?.length) return false;
    const native=window.ino2ubiNativePackage.inspect(archive), block=native?.result.blocks[0];
    if (!native||native.baseline||native.result.blocks.length!==1||native.result.dependencies.length||
        native.result.opaqueBlocks?.length||native.result.diagnostics.some(issue=>issue.severity==='error')||
        block.outputs.some(item=>item.hasVariable===false)||window.ino2ubiNativePackage.physicalPinArchive(native.result)||
        window.ino2ubiNativePackage.specialArrayArchive(native.result)) return false;
    if (!native.required) return true;
    // Embedded libraries alone are not an impediment: the same validated
    // transfer already used by buildStandalone retains every attachment.
    // Keep the source archive on the workspace for that export.
    if (native.result.format!=='legacy'||!archive.files.length) return false;
    try { return reverseProject.archiveLibraries(archive,native.result).length>0; }
    catch (_) { return false; }
  }

  // A user-authored INO is a draft, not a protected native graph. The
  // eligibility analysis recommends roles; it must not prevent manual editing.
  function manualInoRoles() {
    return (!activeImport() || editableStandaloneImport()) && !packageProject && !editingPackageScope && !remoteXYMode &&
      (!isFullEdit() || !fullEditIssues(codeInput.value,state).length) && !state.nativeContainerPlan && !state.nativeGenerationProjection &&
      !state.nativeMainFragments?.length && !state.nativeOutputBindings?.length;
  }

  function variableRoleOptions(name, info, adding = false) {
    const deny = reason => Object.fromEntries(editableVariableRoles.map(role => [role, {
      allowed: role === info.role, reasons: role === info.role ? [] : [reason]
    }]));
    if (adding) return Object.fromEntries(editableVariableRoles.map(role => {
      const allowed=!state.nativeContainerPlan?.complete || ['input','output'].includes(role);
      return [role,{allowed,reasons:allowed ? [] : ['Для нативного контейнера подтверждено добавление контактов.']}];
    }));
    if (parsedSource !== codeInput.value) return deny('Сначала разберите изменённый INO.');
    if (editingPackageScope || remoteXYMode || state.remoteXYUser?.variables[name])
      return deny('Категория защищена структурой блока.');
    if (name === 'En' && enableInput.checked) return deny('Вход En управляется настройкой блока.');
    const portable=!activeImport() && state.nativeContainerPlan?.complete;
    if (portable) {
      const reason=reverseProject.portableDeclarationRestriction(state,name,codeInput.value);
      if (reason) return deny(reason);
    }
    const archive=activeImport(), writer=window.ino2ubiNativePackage;
    const context=archive && packageProject ? professionalRoleContext(currentPackage()) : null;
    const native=archive && writer.inspect(archive);
    const standalone=editableStandaloneImport(archive);
    if (archive && !standalone && !context && (!packageProject || !writer.independentInterface(archive)))
      return deny('Интерфейс нативного, связанного или защищённого блока доступен только для чтения.');
    if (manualInoRoles()) {
      if (activeImport() && info.role==='parameter' && info.isInsertWithoutBrackets)
        return deny('Этот старый параметр подставляет исходный C++ без кавычек. Для смены роли сначала замените его на обычное типизированное объявление.');
      const api=window.ino2ubiVariableRoles;
      const controller=(parts)=> (parts||[]).some(part=>part.parameter===name||controller(part.parts));
      // Source-visible contacts can change role. If a controller ceases
      // to be a parameter, generation-time visibility must be explicitly
      // detached; its runtime C++ if expressions remain untouched.
      const original=window.parseArduinoCode(codeInput.value);
      const sourceInfo=original.variables[name];
      const annotatedVisibility=Boolean(sourceInfo?.condition?.startsWith('visible: ') &&
        sourceInfo.condition===info.condition && sourceInfo.conditionType===info.conditionType);
      if ((info.condition || info.conditionType && info.conditionType!=='none') && !annotatedVisibility ||
          (state.visibilityGroups||[]).some(g=>[g.input,g.valueParameter,...(g.inputs||[]),...(g.outputs||[]),...(g.parameters||[])].includes(name)))
        return deny('Смена категории объекта с отдельной настройкой условий требует согласования привязок.');
      const controlled=(state.conditions||[]).filter(c=>controller(c.parts));
      const controlledNames=controlled.map(c=>c.name);
      const controlledSet=new Set(controlledNames);
      const sourceConditions=new Map((original.conditions||[]).map(c=>[c.name,c]));
      const sourceOnly=controlled.every(c=>c.name.startsWith('visible: ') &&
        JSON.stringify(sourceConditions.get(c.name))===JSON.stringify(c)) &&
        !(state.codeParts||[]).some(part=>controlledSet.has(part.condition)) &&
        !(state.visibilityGroups||[]).some(g=>g.selector===name) &&
        [...Object.entries(state.variables),...(state.defines||[]).map(d=>[d.name,d])].every(([key,v])=>
          !controlledSet.has(v.condition) ||
          (original.variables[key]||original.defines.find(d=>d.name===key))?.condition===v.condition);
      let found;
      try { found=api.analyzeEditable(codeInput.value,state,name).result.variables.find(item=>item.name===name&&item.scope==='global'); }
      catch (_) { /* An inconclusive analysis is advisory for authored INO. */ }
      return Object.fromEntries(editableVariableRoles.map(role=>{
        if (role===info.role) return [role,{allowed:true,reasons:[]}];
        const detach=role!=='parameter' ? controlledNames : [];
        const dropOwn=annotatedVisibility&&role==='variable';
        if (role!=='parameter'&&!sourceOnly)
          return [role,{allowed:false,reasons:['Управляющий параметр используется в отдельно настроенных условиях генерации. Сначала измените эти условия.']}];
        try {
          const source=detach.length ? api.detachVisibleConditions(codeInput.value,detach) : codeInput.value;
          api.rewriteDeclaration(source,name,{role,alias:name,dropVisibility:dropOwn});
        }
        catch (error) { return [role,{allowed:false,reasons:[error.message]}]; }
        const advice=[...(found?.categories[role]?.reasons ||
          ['Безопасность подстановки не подтверждена автоматически. Проверьте код перед экспортом.'])];
        if (info.candidateSourceType && info.candidateSourceType!==info.type)
          advice.push('При смене категории будет восстановлен исходный тип C++: '+info.candidateSourceType+'.');
        const detachVisibility=detach.length>0||dropOwn;
        if (detachVisibility) advice.push('Будут сняты зависимые условия видимости ('+
          (detach.length?detach.length+' условий':name)+'). Код setup и loop не меняется. При обратной смене роли видимость автоматически не восстановится.');
        return [role,{allowed:true,reasons:[],advice,detach,dropOwn,detachVisibility}];
      }));
    }
    try {
      const analysis=window.ino2ubiVariableRoles.analyzeEditable(codeInput.value,state,name,{
        mode:native?.result.format==='legacy'?'basic':'professional',
        completeNative:Boolean(context||archive&&writer.completeRoleProjection(archive,captureWorkspace())),
        manualNative:Boolean(archive&&(standalone||context||writer.independentInterface(archive)))
      });
      const found=analysis.result.variables.find(item=>item.name===name&&item.scope==='global');
      if (!found) return deny(analysis.result.reason || 'Нет однозначного глобального объявления.');
      const categories={...found.categories};
      for (const role of editableVariableRoles) {
        if (role===info.role) { categories[role]={allowed:true,reasons:[]}; continue; }
        const reasons=[...categories[role].reasons];
        if (archive&&!standalone&&!context&&(!['input','parameter'].includes(info.role)||!['input','parameter'].includes(role)))
          reasons.push('Нативный граф допускает только смену входа и параметра. Для остальных категорий требуется подтверждённая реконструкция объявления и его зависимостей.');
        if (archive&&writer.remaining(archive).length) reasons.push('Есть неподтверждённые части нативного блока.');
        if (portable && role==='variable') reasons.push('Для нативного контейнера подтверждены только роли контактов и параметров.');
        if ((!archive||standalone) && categories[role].allowed && !reasons.length) {
          try {
            if (portable) reverseProject.editPortableContainerDeclaration(codeInput.value,name,{role,alias:name});
            else window.ino2ubiVariableRoles.rewriteDeclaration(analysis.source,name,{role,alias:name});
          }
          catch (error) { reasons.push(error.message); }
        }
        if (isFullEdit() && codeInput.value.split('\n').some(line=>{
          const fixed=/^\s*\/\/ INO2UBI_FIXED\s+(.+)$/.exec(line);
          if (!fixed) return false;
          try { return JSON.parse(fixed[1]).name===name; }
          catch (_) { return true; }
        })) reasons.push('Параметр управляет закреплённой конфигурацией исходного блока.');
        categories[role]={...categories[role],allowed:reasons.length===0,reasons};
      }
      return categories;
    } catch (error) { return deny(error.message); }
  }

  function validateRoleAlias(name,role,alias) {
    if (/\r|\n|\|/.test(alias)) throw new Error('Псевдоним должен занимать одну строку без знака |.');
    if (['input','output','parameter'].includes(role)&&Object.entries(state.variables).some(([key,v])=>
      key!==name&&['input','output','parameter'].includes(v.role)&&(v.alias||key)===alias) ||
      ['input','output','parameter'].includes(role)&&state.defines.some(d=>d.role==='parameter'&&(d.alias||d.name)===alias))
      throw new Error('Псевдоним уже используется другим контактом или параметром.');
  }

  function commitVariableRole(name, info, changes, originalState) {
    if (state!==originalState||parsedSource!==codeInput.value) throw new Error('Проект изменился. Откройте переменную заново.');
    const {role}=changes;
    const alias=changes.alias.trim()||(['input','output'].includes(role)?'':name);
    const options=variableRoleOptions(name,info);
    if (!options[role]?.allowed) throw new Error(options[role]?.reasons.join(' ')||'Категория недоступна.');
    validateRoleAlias(name,role,alias);
    if (['input','output'].includes(role)&&alias&&!isFullEdit()&&!/^[A-Za-z_]\w*$/.test(alias))
      throw new Error('Укажите допустимый C++ псевдоним контакта.');
    const api=window.ino2ubiVariableRoles;
    const description=String(info.description||'');
    if (role==='parameter' && /[\r\n|]/.test(description)) throw new Error('Описание параметра содержит разделитель аннотации.');
    const manual=manualInoRoles();
    const original=manual ? window.parseArduinoCode(codeInput.value).variables[name] : null;
    const changedDefault=changes.defaultChanged || manual && original && original.default!==info.default;
    const choice=options[role];
    if (choice.detachVisibility&&!changes.detachConfirmed)
      throw new Error('Подтвердите снятие зависимой видимости. Код останется прежним.');
    const declaration={role,alias,description,...(changedDefault&&{defaultValue:changes.default}),
      ...(choice.dropOwn&&{dropVisibility:true})};
    const portable=state.nativeContainerPlan?.complete;
    const authoredSource=manual&&choice.detach?.length ? api.detachVisibleConditions(codeInput.value,choice.detach) : codeInput.value;
    const source=portable ? reverseProject.editPortableContainerDeclaration(codeInput.value,name,declaration) :
      api.rewriteDeclaration(manual ? authoredSource : api.analyzeEditable(codeInput.value,state,name).source,name,declaration);
    const previous={...state,variables:{...state.variables}};
    delete previous.variables[name];
    const {draft,notices}=portable ? {draft:window.parseArduinoCode(source),notices:[]} : reconcileSketch(source,parsedSource,previous,true,true);
    if (notices.length) throw new Error(notices.join(' '));
    const next=draft.variables[name];
    if (!next||next.role!==role||next.type!==(manual ? original?.type : info.type)||
        next.qualifiers!==(manual ? original?.qualifiers : info.qualifiers))
      throw new Error('После смены категории исходное объявление не удалось подтвердить.');
    const updated={...next,alias,description};
    if (role==='parameter') {
      updated.species=['bool','boolean'].includes(info.type)?'checkbox':'input';
      window.ino2ubiProfessional.validateParameterDefault(name,updated);
    }
    if (!portable) draft.variables={...draft.variables,[name]:updated};
    if (manual) {
      // Commit a coherent draft without requiring unrelated libraries, platform
      // checks, or the entire block export to succeed at each edit.
      const workspace={...captureWorkspace(),source,parsedSource:source,state:draft,platformReview:undefined};
      showWorkspace(workspace);
      const advice=options[role].advice||[];
      setStatus('Категория изменена. '+(advice.length ? 'Рекомендации перед экспортом: '+advice.join(' ') :
        'Проверьте блок перед экспортом.'));
      return;
    }
    const updatedAnalysis=activeImport() && role==='parameter'
      ? api.analyzeEditable(source,draft,name,{manualNative:true}).result
      : api.analyze(source,{state:draft});
    const checked=updatedAnalysis.variables.find(item=>item.scope==='global'&&item.name===name);
    if (!checked?.categories[role]?.allowed) throw new Error(checked?.categories[role]?.reasons.join(' ')||'Повторный анализ не подтвердил категорию.');
    // Source, parsed state and export are all staged before touching the editor.
    const workspace={...captureWorkspace(),source,parsedSource:source,state:draft,platformReview:undefined};
    assertCppSyntax(source);
    const checks=runChecks(source,draft,workspace);
    if (checks.errors.length) throw new Error(checks.errors.join('\n'));
    const generated=packageProject?buildPackage(currentPackage(workspace)):buildStandalone(source,draft,workspace);
    if (!generated) throw new Error('Не удалось подтвердить экспорт изменённого блока.');
    if (generated.xml&&!compat.inspectGeneratedXml(generated.xml).valid) throw new Error('Экспорт образует недопустимый XML.');
    if (packageProject) packageProject=currentPackage(workspace);
    showWorkspace(workspace);
    const pending=fullEditIssues(source,draft);
    setStatus(pending.length?'Категория изменена. Перед экспортом: '+pending.join(' '):
      'Категория изменена. Объявление, повторный анализ и экспорт проверены.');
  }

  function openEditVariable(name, info, tr, adding = false) {
    modalEditTitle.textContent = 'Переменная: ' + variableDisplayName(name, info);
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
    modalEditBody.innerHTML = '<div class="form-row"><label>Роль</label><select id="editRole"><option value="variable" ' + roleOpt + '>variable</option><option value="input" ' + inputOpt + '>input</option><option value="output" ' + outputOpt + '>output</option><option value="parameter" ' + parOpt + '>parameter</option></select></div><div class="form-row"><label>Псевдоним</label><input type="text" id="editAlias" value="' + escapeAttr(info.alias ?? name) + '"></div><div class="form-row"><label>По умолчанию</label><input type="text" id="editDefault" value="' + escapeAttr(info.default != null ? String(info.default) : '') + '"></div>';
    modalEdit.hidden = false;
    const roleField = document.getElementById('editRole');
    const aliasField = document.getElementById('editAlias');
    const defaultField = document.getElementById('editDefault');
    const originalState = state;
    const ordinary = (!activeImport()||editableStandaloneImport()) && !editingPackageScope && !remoteXYMode;
    const nativeRoleEdit = !editingPackageScope && !remoteXYMode && packageProject &&
      window.ino2ubiNativePackage.inspect(activeImport())?.mode === 'professional';
    const writer = window.ino2ubiNativePackage;
    const nativeIndependent = !editingPackageScope && packageProject && writer.independentInterface(activeImport()) &&
      !professionalRoleContext(currentPackage());
    const fullEdit = ordinary && !activeImport() && !packageProject && isFullEdit();
    let independent;
    if (!fullEdit && canIndependentEdit()) {
      try {
        const session = prepareIndependentEdit(), projected = session.copy.state.variables[name];
        if (projected?.role === info.role && projected.type === info.type &&
            !fullEditIssues(session.copy.source,session.copy.state).length)
          independent = session;
      } catch (_) { /* The existing native operation remains available. */ }
    }
    const availableRoles=variableRoleOptions(name,info,adding);
    const copyRoles = new Set();
    if (independent && !adding && !info.condition && (!info.conditionType || info.conditionType === 'none')) {
      try {
        const api = window.ino2ubiVariableRoles;
        const analysis = api.analyzeEditable(independent.copy.source,independent.copy.state,name,{mode:'professional'});
        const found = analysis.result.variables.find(item=>item.name===name&&item.scope==='global');
        const copy=independent.copy;
        const plain=!copy.state.nativeContainerPlan&&!copy.state.nativeGenerationProjection&&
          !copy.state.nativeMainFragments?.length&&!copy.state.nativeOutputBindings?.length&&
          !(copy.state.conditions||[]).length&&!(copy.state.visibilityGroups||[]).length&&
          !(copy.state.codeParts||[]).length;
        for (const role of editableVariableRoles) {
          if (role===info.role || availableRoles[role].allowed) continue;
          if (!plain) {
            if (!found?.categories[role]?.allowed) continue;
            if (!availableRoles[role].reasons.every(reason=>reason.startsWith('Нативный граф допускает') ||
                reason.startsWith('Интерфейс нативного,'))) continue;
          }
          try { api.rewriteDeclaration(analysis.source,name,{role,alias:name}); }
          catch (_) { continue; }
          availableRoles[role] = plain ? {allowed:true,reasons:[],advice:[
            ...(found?.categories[role]?.reasons||[])
          ]} : found.categories[role];
          copyRoles.add(role);
        }
      } catch (_) { /* Unconfirmed categories remain unavailable. */ }
    }
    const roleReasons=document.createElement('p');
    roleReasons.id='editRoleReasons'; roleReasons.className='hint';
    roleField.setAttribute('aria-describedby',roleReasons.id);
    roleField.parentElement.after(roleReasons);
    for (const option of roleField.options) {
      const result=availableRoles[option.value];
      option.disabled=!result.allowed;
      option.title=(result.allowed ? result.advice||[] : result.reasons).join(' ');
      if (option.disabled) option.textContent+=' — недоступно';
    }
    const detachLabel=document.createElement('label');
    detachLabel.className='hint'; detachLabel.hidden=true;
    const detachCheck=document.createElement('input');
    detachCheck.type='checkbox'; detachCheck.id='editDetachVisibility';
    detachLabel.append(detachCheck,document.createTextNode(' Снять зависимую видимость. Сохранить исходные условия if в коде.'));
    roleReasons.after(detachLabel);
    const refreshRoleReasons=()=>{
      detachLabel.hidden=!availableRoles[roleField.value]?.detachVisibility;
      detachCheck.checked=false;
      const selected=availableRoles[roleField.value];
      const advice=selected?.advice||[];
      roleReasons.textContent=selected?.allowed
        ? (advice.length?'Рекомендации: '+advice.join(' '):'')
        : (selected?.reasons||[]).join(' ');
      roleReasons.hidden=!roleReasons.textContent;
    };
    refreshRoleReasons();
    let typeField, descriptionField, nativeNameField;
    let originalNativeName;
    if (nativeIndependent || fullEdit || independent) {
      const field = (label, input) => {
        const row = document.createElement('div'); row.className = 'form-row';
        const caption = document.createElement('label'); caption.textContent = label;
        row.append(caption, input); modalEditBody.appendChild(row);
        return input;
      };
      typeField = field('Тип', document.createElement('select'));
      typeField.id = 'editNativeType';
      setParameterOptions(typeField, [...new Set([info.type, ...reverseProject.nativeTypes().values()])].map(type => [type, type]), info.type);
      if (fullEdit || independent && !nativeIndependent) {
        nativeNameField = field('Имя C++',document.createElement('input'));
        nativeNameField.id = 'editNativeName'; nativeNameField.value = name;
      } else if (writer.inspect(activeImport()).mode === 'professional' && ['input', 'output'].includes(info.role)) {
        const archive = activeImport(), native = writer.inspect(archive);
        originalNativeName = reverseProject.originalNames(native.result, activePackageBlock, false, archive.physicalPinProjection === true).get(name);
        nativeNameField = field('Имя в FLProg', document.createElement('input'));
        nativeNameField.id = 'editNativeName';
        nativeNameField.value = originalNativeName ?? name;
      }
      if (fullEdit || independent && !nativeIndependent || info.role === 'parameter' || writer.inspect(activeImport()).mode === 'legacy') {
        descriptionField = field('Описание', document.createElement('textarea'));
        descriptionField.id = 'editNativeDescription';
        descriptionField.value = info.description ?? '';
      }
      if (fullEdit && !adding) {
        const remove = document.createElement('button'); remove.type='button'; remove.id='editFullDelete';
        remove.className='btn btn-secondary'; remove.textContent='Удалить объявление'; modalEditBody.appendChild(remove);
        remove.onclick = () => {
          try { commitFullVariable(name,info,{name},false,true); }
          catch (error) { setStatus(error.message,true); }
        };
      }
    }
    const roleTransition = role => role!==info.role && Boolean(availableRoles[role]?.allowed);
    const nativeParameterEdit = role => nativeRoleEdit && packageProject.roleReconstruction === true &&
      info.role === 'parameter' && role === 'parameter' && !info.candidateSourceType;
    // Native contacts can have an empty label and no stored initializer. Display
    // useful suggestions without changing the imported workspace or SIXX graph.
    const nativeInputPreview = info.role === 'input' && (nativeIndependent || nativeRoleEdit &&
      Boolean(professionalRoleContext(currentPackage())));
    if (nativeInputPreview) {
      if (!aliasField.value.trim()) aliasField.value = name;
      if (info.default == null && info.type !== 'String')
        defaultField.value = info.type === 'bool' || info.type === 'boolean' ? 'false' : '0';
    }
    const initialAlias = aliasField.value;
    const initialDefault = defaultField.value;
    roleField.onchange = function () {
      refreshRoleReasons();
      if (!roleTransition(roleField.value)) return;
      if (roleField.value === 'parameter') {
        if (!aliasField.value.trim()) aliasField.value = name;
        if (!defaultField.value.trim() && info.type !== 'String')
          defaultField.value = info.type === 'bool' || info.type === 'boolean' ? 'false' : '0';
      } else if (!nativeIndependent && !fullEdit && aliasField.value && !/^[A-Za-z_]\w*$/.test(aliasField.value)) {
        // Ordinary INO contacts retain the existing ASCII alias restriction.
        aliasField.value = name;
      }
    };
    modalSave.onclick = function () {
      var role = roleField.value;
      var alias = aliasField.value;
      var def = defaultField.value.trim();
      if (!activeImport() && (state.nativeContainerPlan?.activeGeneration && info.role==='parameter' ||
          state.nativeContainerPlan?.editableQuotedStrings && info.nativeQuotedString)) {
        try {
          if (state!==originalState || parsedSource!==codeInput.value || role!==info.role || alias!==initialAlias ||
              typeField && typeField.value!==info.type || nativeNameField && nativeNameField.value!==name ||
              descriptionField && descriptionField.value!==(info.description ?? ''))
            throw new Error('Измените только значение нативного параметра в разобранном INO.');
          const source=info.type==='String' ? reverseProject.editPortableStringDefault(parsedSource,name,defaultField.value) :
            reverseProject.editActiveContainerParameter(parsedSource,name,def);
          const workspace={...captureWorkspace(),source,parsedSource:source,state:window.parseArduinoCode(source)};
          buildStandalone(source,workspace.state,workspace);
          showWorkspace(workspace);
          modalEdit.hidden=true;
          setStatus('Значение параметра сохранено.');
        } catch (error) { setStatus(error.message,true); }
        return;
      }
      if (copyRoles.has(role)) {
        try {
          if (typeField && typeField.value !== info.type || nativeNameField &&
              nativeNameField.value !== (nativeIndependent ? originalNativeName ?? name : name))
            throw new Error('Сохраните изменение типа или имени отдельно от категории.');
          if (state !== originalState || parsedSource !== codeInput.value) throw new Error('Проект изменился. Откройте переменную заново.');
          beginIndependentEdit(independent);
          commitVariableRole(name,independent.copy.state.variables[name],{role,alias,default:def,defaultChanged:defaultField.value!==initialDefault},state);
        } catch (error) {
          if (!activeImport()) rollbackIndependentEdit(independent);
          setStatus(error.message,true);
        }
        return;
      }
      if (independent && !nativeIndependent && (typeField.value !== info.type || nativeNameField.value.trim() !== name ||
          descriptionField.value !== (info.description ?? ''))) {
        if (role !== info.role) { setStatus('Сохраните изменение типа или имени отдельно от категории.',true); return; }
        const changes = {name:nativeNameField.value.trim(),role,alias,default:def,type:typeField.value,
          description:descriptionField.value};
        try {
          if (state !== originalState || parsedSource !== codeInput.value) throw new Error('Проект изменился. Откройте переменную заново.');
          beginIndependentEdit(independent);
          commitFullVariable(name,independent.copy.state.variables[name],changes,false,false,true);
        } catch (error) {
          if (!activeImport()) rollbackIndependentEdit(independent);
          setStatus(error.message,true);
        }
        return;
      }
      if (!adding && role!==info.role) {
        try {
          const fresh=variableRoleOptions(name,info);
          if (!fresh[role]?.allowed) throw new Error(fresh[role]?.reasons.join(' ')||'Категория недоступна.');
          if (state!==originalState) throw new Error('Проект изменился. Откройте переменную заново.');
          if (ordinary) {
            if (fullEdit&&(typeField.value!==info.type||nativeNameField.value.trim()!==name))
              throw new Error('Сначала сохраните имя и тип отдельно; смена категории проверяется для исходного объявления.');
            commitVariableRole(name,info,{role,alias,default:def,defaultChanged:defaultField.value!==initialDefault,detachConfirmed:detachCheck.checked},originalState);
            return;
          }
          if (nativeIndependent&&typeField.value!==info.type) throw new Error('Сначала сохраните тип отдельно от категории.');
        } catch (error) {
          let status=modalEditBody.querySelector('.status');
          if (!status) { status=document.createElement('p'); status.className='status'; modalEditBody.appendChild(status); }
          setStatus(error.message,true,status); return;
        }
      }
      if (!adding && role===info.role && info.candidateSourceType) {
        if (alias===initialAlias && defaultField.value===initialDefault) { modalEdit.hidden=true; return; }
        let status=modalEditBody.querySelector('.status');
        if (!status) { status=document.createElement('p'); status.className='status'; modalEditBody.appendChild(status); }
        setStatus('Измените свойства подтверждённого параметра через существующую кнопку его свойств.',true,status); return;
      }
      if (fullEdit) {
        try {
          commitFullVariable(name,info,{name:nativeNameField.value.trim(),role,alias,default:def,type:typeField.value,
            description:descriptionField.value},adding);
        } catch (error) {
          let status = modalEditBody.querySelector('.status');
          if (!status) { status=document.createElement('p'); status.className='status'; modalEditBody.appendChild(status); }
          setStatus(error.message,true,status);
        }
        return;
      }
      // Confirming an unchanged input must not materialize display suggestions
      // as native edits. Defaults become real values only on parameter conversion.
      if (!nativeIndependent && nativeInputPreview && role === info.role && alias === initialAlias &&
          defaultField.value === initialDefault && state === originalState) {
        modalEdit.hidden = true;
        return;
      }
      if (nativeIndependent) {
        try {
          const archive = activeImport(), native = writer.inspect(archive);
          const blockKey = activePackageBlock ?? native.result.blocks[0].key;
          const names = reverseProject.originalNames(native.result, blockKey, false, archive.physicalPinProjection === true, true);
          const itemKey = names.get(name);
          const changes = { role };
          if (alias !== initialAlias) changes.alias = alias;
          if (nativeNameField && nativeNameField.value !== originalNativeName) changes.name = nativeNameField.value;
          if (typeField.value !== info.type) changes.type = typeField.value;
          if (descriptionField && descriptionField.value !== (info.description ?? '')) changes.description = descriptionField.value;
          if (role === 'parameter' && (role !== info.role || def !== String(info.default ?? ''))) {
            if (info.type === 'String') changes.defaultValue = def.startsWith('"') ? JSON.parse(def) : def;
            else if (def !== '') changes.defaultValue = def;
          }
          const edited = writer.editInterface(currentPackage(), blockKey, itemKey, changes);
          modalEdit.hidden = true;
          openPackageFile(edited, edited.blocks[0].id, {saved:true});
          if (ubiSelection?.currentOriginal === archive.original) ubiSelection.currentOriginal = edited.reverseImport.original;
          document.querySelector('[data-tab="variables"]').click();
          setStatus('Свойства переменной сохранены.');
        } catch (error) {
          let status = modalEditBody.querySelector('.status');
          if (!status) { status = document.createElement('p'); status.className = 'status'; modalEditBody.appendChild(status); }
          setStatus(error.message, true, status);
        }
        return;
      }
      const transition = roleTransition(role);
      const nativeRoleChange = nativeRoleEdit && (transition || nativeParameterEdit(role));
      const reject = message => {
        let status = modalEditBody.querySelector('.status');
        if (!status) { status = document.createElement('p'); status.className = 'status'; status.setAttribute('role', 'alert'); modalEditBody.appendChild(status); }
        setStatus(message, true, status);
      };
      if (transition || nativeRoleChange) {
        if (nativeRoleChange && !professionalRoleContext(currentPackage())) {
          reject('Для этого Professional недоступна безопасная реконструкция с изменением ролей. Связанные, защищённые блоки и вложения остаются на нативном пути.'); return;
        }
        if (state !== originalState || parsedSource !== codeInput.value) { reject('Скетч или проект изменился. Повторите разбор и откройте переменную заново.'); return; }
        if (info.condition || info.conditionType && info.conditionType !== 'none') { reject('Сначала снимите условие видимости элемента.'); return; }
        if (role === 'parameter' && !alias.trim()) alias = name;
        if (role === 'input' && alias && !/^[A-Za-z_]\w*$/.test(alias)) { reject('Укажите допустимый C++ псевдоним входа.'); return; }
        if (role === 'parameter' && Object.entries(state.variables).some(([key,v]) => key !== name && ['input','output','parameter'].includes(v.role) && (v.alias || key) === alias.trim()) ||
            role === 'parameter' && state.defines.some(d => d.role === 'parameter' && (d.alias || d.name) === alias.trim())) {
          reject('Имя параметра уже используется.'); return;
        }
      }
      // Псевдоним может содержать любые символы, в том числе пробелы и русские буквы
      if (!alias.trim()) {
        if (!['input', 'output'].includes(role)) { setStatus('Псевдоним не может быть пустым', true); return; }
        alias = '';
      }
      const updated = { ...state.variables[name], role, alias, default: def || null };
      if (transition || nativeRoleChange) {
        // The C++ declaration and key stay intact; the existing generator emits
        // the appropriate contact or parameter tag from this draft.
        if (transition) for (const field of ['species','minimumValue','maximumValue','choices','checkboxText','unit','scope','folder',
          'descriptionFormat','isInsertWithoutBrackets']) delete updated[field];
        // Professional descriptions belong to parameters, not input contacts.
        if (nativeRoleChange && transition && role !== 'parameter') {
          const prior = professionalRoleContext(currentPackage()).base.workspace.state.variables[name];
          if (prior.role !== 'parameter' && prior.description !== undefined) updated.description = prior.description;
          else delete updated.description;
        }
        if (nativeRoleChange&&transition&&role!=='parameter'&&def) {
          try { updated.default=window.ino2ubiVariableRoles.literalDefault(name,info.type,def); }
          catch (error) { reject(error.message); return; }
        }
        if (role === 'parameter') {
          updated.alias = alias.trim();
          if (transition) updated.species = info.type === 'bool' || info.type === 'boolean' ? 'checkbox' : 'input';
          try { updated.default = window.ino2ubiProfessional.validateParameterDefault(name, updated); }
          catch (error) { reject(error.message); return; }
        }
        // Validate before changing editor state, including parameter references,
        // visibility groups and the normal generator's structural checks.
        const draft = { ...state, variables: { ...state.variables, [name]: updated } };
        try {
          const checks = runChecks(codeInput.value, draft);
          if (checks.errors.length) throw new Error(checks.errors.join('\n'));
          if (!nativeRoleChange) buildProfessional(codeInput.value, draft);
        } catch (error) { reject(error.message); return; }
      }
      if (role !== info.role || !['parameter', 'input', 'output'].includes(role)) {
        delete updated.conditionType;
        delete updated.condition;
      }
      const draft = { ...state, variables: { ...state.variables, [name]: updated } };
      if (nativeRoleChange) {
        const staged = { ...currentPackage({ ...captureWorkspace(), state: draft }), roleReconstruction: true };
        try { buildProfessionalRoleCopy(staged); }
        catch (error) { reject(error.message); return; }
        packageProject = staged;
        state = draft;
      } else if (!commitManualEdit(draft)) return;
      tr.cells[0].textContent = variableDisplayName(name, updated);
      tr.cells[2].textContent = role;
      tr.cells[3].textContent = updated.alias;
      tr.cells[4].textContent = updated.default ?? '';
      modalEdit.hidden = true;
      if (role !== info.role) renderVariables({ keepCandidates: true });
      else conditionEditor.refresh();
      if (nativeRoleChange) {
        renderImportInfo();
        setStatus('Роль сохранена.');
      } else setStatus('Сохранено');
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


  // Native settings edits use the same validated reconstruction as role edits.
  // Keep the original graph immutable and restore the last committed controls on failure.
  function commitProfessionalSettings() {
    if (!packageProject || window.ino2ubiNativePackage.inspect(activeImport())?.mode !== 'professional') return false;
    const previous = tree.entries(packageProject.blocks).find(({ node }) => node.id === activePackageBlock)?.node.workspace;
    if (!previous) return true;
    const draft = { ...currentPackage(), roleReconstruction: true };
    try {
      if (editingPackageScope) throw new Error('Настройки общего контейнера защищены нативной структурой.');
      if (!professionalRoleContext(draft)) {
        if (!canIndependentEdit()) throw new Error('Настройки защищённого или связанного Professional недоступны для изменения.');
        const session = prepareIndependentEdit(previous);
        const workspace = {...session.copy,description:blockDesc.value,en:enableInput.checked,multiple:allowMultipleInstances.checked};
        const issues = fullEditIssues(workspace.source,workspace.state);
        if (issues.length) throw new Error(issues.join(' '));
        buildStandalone(workspace.source,workspace.state,workspace);
        session.copy = workspace;
        beginIndependentEdit(session);
        setStatus('Настройки сохранены.');
        return true;
      }
      buildProfessionalRoleCopy(draft);
      packageProject = draft;
      renderImportInfo();
      packageEditor.refresh();
      conditionEditor.refresh();
      setStatus('Настройки сохранены.');
    } catch (error) {
      blockDesc.value = previous.description;
      enableInput.checked = previous.en;
      allowMultipleInstances.checked = previous.multiple;
      conditionEditor.refresh();
      setStatus(error.message, true);
    }
    return true;
  }

  blockDesc.addEventListener('change', function () {
    if (!blockDesc.readOnly) commitProfessionalSettings();
  });

  // The En checkbox changes which names are reserved and what is exported: re-run the checks at once.
  enableInput.addEventListener('change', function () {
    if (commitProfessionalSettings()) return;
    conditionEditor.refresh();
    if (parsedSource === codeInput.value && codeInput.value.trim() && !remoteXYMode) {
      const result = runChecks(codeInput.value, state);
      showEsp32Diagnostics(result, codeInput.value);
      setStatus((enableInput.checked ? 'Вход En включён. ' : 'Вход En отключён. ') + 'Ошибок: ' + result.errors.length, !!result.errors.length);
    }
  });

  allowMultipleInstances.addEventListener('change', function () {
    if (commitProfessionalSettings()) return;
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
    return Boolean(project.conditions?.length || project.codeParts?.length || project.visibilityGroups?.length || project.nativeMainFragments?.length || project.nativeOutputBindings?.length || project.nativeContainerPlan || project.commonCode || project.autoCommonCode === false ||
      Object.values(project.variables).some(hasContactVisibility));
  }

  function reconcileSketch(code, lastSource, previous, revalidate = false, preserveFunctions = false) {
    const { leading_comment, ...fresh } = window.parseArduinoCode(code);
    if (lastSource === null || (!activeImport() && !revalidate && hasRemoteXY(lastSource)))
      return { leading_comment, draft: fresh, validate: false, notices: [] };
    if (code === lastSource && !revalidate) return { leading_comment, draft: previous, validate: false, notices: [] };

    const original = window.parseArduinoCode(lastSource);
    if (activeImport()?.nativeOutputProjection && previous.nativeOutputBindings?.length) {
      reverseProject.restoreOutputBindingState(original,lastSource,previous.nativeOutputBindings,previous.variables);
      reverseProject.restoreOutputBindingState(fresh,code,previous.nativeOutputBindings,previous.variables);
    }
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
    if (preserveFunctions || (packageProject && window.ino2ubiNativePackage.inspect(activeImport())?.baseline)) {
      for (const [name, fn] of Object.entries(previous.functions)) {
        const originalFn = original.functions[name];
        const next = draft.functions[name];
        if (!originalFn || fn.body === originalFn.body) continue;
        if (!next || (next.body !== originalFn.body && next.body !== fn.body))
          throw new Error('Функция «' + name + '» изменена в скетче и редакторе функций. Согласуйте правки перед разбором.');
        next.body = fn.body;
      }
    }
    const retained = ['codeParts', 'visibilityGroups', 'commonCode', 'autoCommonCode', 'importLabel', 'importEnableContact',
      'physicalPins', 'specialArrays'];
    if (original.nativeContainerPlan && !fresh.nativeContainerPlan)
      throw new Error('INO: удалены метаданные нативного контейнера.');
    if (original.nativeGenerationProjection && !fresh.nativeGenerationProjection)
      throw new Error('INO: удалены метаданные условий генерации');
    if (fresh.nativeGenerationProjection && (!original.nativeGenerationProjection ||
        JSON.stringify(original.codeParts)!==JSON.stringify(fresh.codeParts))) {
      if (previous.codeParts?.length && JSON.stringify(previous.codeParts)!==JSON.stringify(original.codeParts))
        throw new Error('INO: условные фрагменты изменены одновременно в исходнике и редакторе');
      retained.splice(retained.indexOf('codeParts'),1);
    }
    if (previous.nativeMainFragments) {
      retained.push('nativeMainFragments');
      draft.leading_comment = leading_comment;
    }
    if (previous.nativeOutputBindings && !isFullEdit(code)) retained.push('nativeOutputBindings');
    if (isFullEdit(code) && previous.fullEditConfirmation && previous.fullEditConfirmation===fullEditReviewSignature(code,draft))
      draft.fullEditConfirmation=previous.fullEditConfirmation;
    for (const field of retained)
      draft[field] = previous[field];

    const oldConditions=(original.conditions || []).filter(condition=>condition.fromIno);
    const sourceConditions=(draft.conditions || []).filter(condition=>condition.fromIno);
    if (oldConditions.length || sourceConditions.length) {
      const retainedConditions=(previous.conditions || []).filter(condition=>
        !oldConditions.some(old=>JSON.stringify(old)===JSON.stringify(condition)));
      draft.conditions=[...sourceConditions.filter(condition=>!retainedConditions.some(old=>old.name===condition.name) &&
        (!oldConditions.some(old=>old.name===condition.name) || (previous.conditions || []).some(old=>old.name===condition.name))),...retainedConditions];
    } else draft.conditions=previous.conditions;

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
      if (packageProject && window.ino2ubiNativePackage.inspect(activeImport())?.mode === 'professional')
        throw new Error('Интерфейс и определения нативного блока Professional доступны только для чтения.');
      if (packageProject || hasGenerationSettings(state)) {
        if (parsedSource !== codeInput.value) throw new Error('Скетч изменился. Сначала разберите код.');
        buildProfessional(parsedSource, draft);
      }
      state = draft;
      renderFullEditReview();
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
      label: project.importLabel,
      targetProfile: compat.profileForWorkspace(workspace)?.id,
      description: compat.targetDescription(workspace.description, compat.profileForWorkspace(workspace)),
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
    if (workspaceImport?.blockers.length) return;
    return buildStandalone(code, project);
  }

  function buildStandalone(code, project, workspace = captureWorkspace()) {
    if (compat.profileForWorkspace(workspace)?.board === 'STM32F103' && workspace.exportMode === 'basic' && !workspace.reverseImport)
      return window.buildStm32Basic(code, project, { ...workspace, description: compat.targetDescription(workspace.description, compat.profileForWorkspace(workspace)) });
    if (!window.ino2ubiProfessional?.build) throw new Error('Генератор Code Professional не загружен.');
    const nativeMigration = window.ino2ubiNativePackage.migrateStandaloneHeaders({ ...workspace, source: code, state: project });
    if (nativeMigration) return nativeMigration;
    return window.ino2ubiProfessional.build({
      ...professionalBuildOptions(project, workspace),
      embeddedLibraries: reverseProject.archiveLibraries(workspace.reverseImport),
      state: project,
      source: code,
      setupCode: window.extractFunctionBody(code, 'setup'),
      loopCode: window.extractFunctionBody(code, 'loop')
    });
  }

  const tree = window.ino2ubiPackageEditor;

  function emptyWorkspace() {
    return { source: '', parsedSource: null, name: 'Custom Block', description: '', en: false, multiple: false,
      core: getCoreVersion(), ...compat.targetGroupSettings(getProfile()),
      state: { variables: {}, functions: {}, global_includes: [], defines: [], extra_declarations: [], static_declarations: [] } };
  }

  function captureWorkspace() {
    const review = platformReview?.source === codeInput.value && { mode: platformReview.mode, analysis: platformReview.analysis };
    return { source: codeInput.value, parsedSource, state, name: blockName.value.trim() || 'Custom Block',
      description: blockDesc.value, en: enableInput.checked, multiple: allowMultipleInstances.checked, core: getCoreVersion(),
      exportMode: directBasic() ? 'basic' : 'professional',
      ...(getCoreVersion() !== DEFAULT_ARDUINO_CORE && { targetProfile: getProfile().id }), ...compat.targetGroupSettings(getProfile()),
      ...(review && { platformReview: review }),
      ...currentOrigin(), ...(workspaceAdaptation && { adaptation: workspaceAdaptation }),
      remote: remoteXYMode, remotePreview: remoteXYPreview, remoteData: remoteXYData, eeprom: remoteXYEepromOffset?.value,
      bidirectional: remoteXYBidirectional?.checked, ...(workspaceImport && { reverseImport: workspaceImport }),
      ...(workspaceExportIdentity && { exportIdentity: workspaceExportIdentity }) };
  }

  function currentPackage(workspace = captureWorkspace()) {
    if (!packageProject || activePackageBlock === null) return packageProject;
    return { ...packageProject, blocks: tree.update(packageProject.blocks, activePackageBlock,
      node => [{ ...node, name: workspace.name, workspace }]) };
  }

  function showWorkspace(workspace) {
    clearCodeCopyFeedback();
    libraryReplacementControls.invalidate();
    closeAdaptationPreview();
    resetQuickFix();
    workspaceImport = workspace.reverseImport;
    workspaceExportIdentity = workspace.exportIdentity;
    workspaceAdaptation = workspace.adaptation;
    workspaceOrigin = compat.sourcePlatformSettings(workspace);
    codeInput.value = workspace.source;
    window.ino2ubiEditorUI?.refresh(true);
    platformReview = workspace.platformReview && { ...workspace.platformReview, source: codeInput.value };
    parsedSource = workspace.parsedSource;
    state = workspace.state;
    blockName.value = workspace.name;
    blockDesc.value = workspace.description;
    enableInput.checked = workspace.en;
    allowMultipleInstances.checked = workspace.multiple;
    selectTarget(workspace);
    exportMode.value = workspace.exportMode === 'basic' && getProfile().board === 'STM32F103' ? 'basic' : 'professional';
    btnCheckEsp32.textContent = 'Проверить ' + getProfile().board;
    renderPlatformReport();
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
    renderImportInfo();
  }

  function selectPackageBlock(id) {
    packageProject = currentPackage();
    activePackageBlock = id;
    editingPackageScope = false;
    const node = tree.entries(packageProject.blocks).find(entry => entry.node.id === id)?.node;
    showWorkspace(node ? { ...node.workspace, name: node.name } : emptyWorkspace());
  }

  function professionalWarnings(project, native) {
    const diagnostics = nativeLibraryWarnings(project.reverseImport);
    const compatibility = window.ino2ubiPlatformCompatibility;
    const warnings = window.ino2ubiCppWarnings;
    for (const { node } of tree.entries(project.blocks)) {
      if (tree.isFolder(node)) continue;
      const { core, source, state } = node.workspace;
      const profile = compat.profileForWorkspace(node.workspace);
      if (!compatibility.supported(profile)) continue;
      const label = 'Блок «' + node.name + '»';
      const main = { blockId: node.id, label };
      const view = compatibility.inspect(source, profile);
      const definite = view.definite;
      {
        const archive = project.reverseImport;
        const settings = { ...node.workspace, ...legacyLibrarySettings(state, native, node.id, profile, archive) };
        const configuration = Object.fromEntries((archive.generationPreviewConfig || [])
          .filter(entry => entry.blockKey === node.id).map(entry => [entry.parameterKey, entry.value]));
        const complete = completeGenerationContext(native, node.id, node.workspace, project, archive);
        const preview = complete && reverseProject.generationPreviewAvailable(native.result, node.id, true) ?
          reverseProject.generationPreview(native.result, node.id, node.workspace, configuration, profile.board,
            archive.physicalPinProjection === true, true, archive.nativeUuidProjection === true, archive.nativeOutputProjection === true,
            archive.nativeStringProjection === true, archive.nativeOutputRoundtrip === true) : null;
        // Inspect only a resolved generation projection or the unconditional editable portions.
        // The original protected UBI is still exported without rewriting its native code.
        const resolved = preview && !preview.unresolved.length && !preview.diagnostics.length;
        const hardwareClaims = [];
        const review = (text, target, parsed) => {
          const result = profile.experimental || profile.board === 'STM32F103' ? compatibility.analyze(text, parsed, profile, settings) :
            window.ino2ubiStm32Resources.analyze(text, parsed, profile, settings, compatibility.inspect(text, profile));
          hardwareClaims.push(...(result.claims || []).filter(claim => claim.key.startsWith('stm32-timer:')).map(claim => ({ ...claim, target })));
          for (const issue of result.issues.filter(issue => /^PLATFORM-STM32-/.test(issue.code) ||
            profile.experimental && /^(?:PLATFORM-API|PLATFORM-LIBRARY-3311|PLATFORM-CONDITION)$/.test(issue.code) ||
            profile.board === 'STM32F103' && /^(?:PLATFORM-API|PLATFORM-CONDITION|PLATFORM-LIBRARY(?:-.*)?)$/.test(issue.code)))
            diagnostics.push({ ...issue, source: text, target });
        };
        if (resolved) review(preview.source, { ...main, kind: 'generation-preview', label: label + ' · Код генерации' }, null);
        else {
          review(source, main, state);
          for (const [index, part] of (state.codeParts || []).entries())
            if (!part.condition && (part.conditionType ?? 'none') === 'none')
              review(part.source, { ...main, kind: 'fragment', index, section: part.section, label: label + ' · ' + part.name }, null);
          if ((profile.experimental || profile.board === 'STM32F103') &&
              (preview?.unresolved.length || preview?.diagnostics.length || state.codeParts?.some(part => (part.conditionType ?? 'none') !== 'none')))
            diagnostics.push({ code: 'PLATFORM-REVIEW', severity: 'warning', source, target: main, offset: null,
              message: profile.board + ' Core ' + profile.core + '. Совместимость нативных условных секций не подтверждена.',
              advice: 'Проверьте выбранные условия генерации и фактическую сборку блока в FLProg.' });
        }
        if (!resolved && profile.board === 'STM32F103') {
          const crossFragment = window.ino2ubiStm32Resources.conflicts(hardwareClaims).filter(issue =>
            !diagnostics.some(existing => existing.code === issue.code && existing.source === issue.source && existing.offset === issue.offset && existing.target?.blockId === node.id));
          diagnostics.push(...crossFragment);
        }
      }
      for (const issue of warnings.inspect(source, { definite, ...sketchWarningOptions(state) }))
        diagnostics.push({ ...issue, source, target: main });
      for (const [index, part] of (state.codeParts || []).entries()) {
        if ((profile.experimental || profile.board === 'STM32F103') && (part.condition || (part.conditionType ?? 'none') !== 'none')) continue;
        const options = window.ino2ubiNativePackage.warningOptions(native, node.id, state, index, source);
        const target = { blockId: node.id, kind: 'fragment', index, section: part.section,
          label: 'Нативный фрагмент «' + part.name + '» · ' + label };
        for (const issue of [...warnings.inspect(part.source, options),
          ...window.ino2ubiCStringCheck.inspect(part.source, profile)]) {
          diagnostics.push({ ...issue, source: part.source, target });
        }
      }
    }
    return diagnostics;
  }

  function buildPackage(project, { exporting = false, removedSharedNames, reviewImport = false, selectedId } = {}) {
    if (exporting) for (const {node} of tree.entries(project.blocks)) if (node.workspace) {
      const issues = fullEditIssues(node.workspace.source,node.workspace.state);
      if (issues.length) throw new Error(issues.join('\n'));
    }
    const nativePackage = window.ino2ubiNativePackage;
    const native = nativePackage.inspect(project.reverseImport);
    if (project.roleReconstruction !== undefined && project.roleReconstruction !== true)
      throw new Error('Недопустимый режим реконструкции ролей.');
    if (project.roleReconstruction === true) {
      if (selectedId !== undefined && selectedId !== project.blocks[0]?.id)
        throw new Error('Выбранный блок не соответствует реконструкции ролей.');
      const result = buildProfessionalRoleCopy(project);
      return exporting ? result : undefined;
    }
    if (reviewImport && native?.result.diagnostics.some(issue => issue.severity === 'error'))
      throw new Error('Повреждён исходный UBI/UBL в проекте. ' +
        native.result.diagnostics.find(issue => issue.severity === 'error').message);
    if (reviewImport && project.reverseImport?.nativeFragmentEdits?.length) nativePackage.build(project, native);
    if (native?.required || native?.baseline) {
      if (!exporting) return;
      if (!native.baseline) requireImportExport(project.reverseImport);
      const result = nativePackage.build(project, native, selectedId);
      if (result.preserved) return { ...result, platformIssues: [] };
      if (result.professional) {
        result.platformIssues = professionalWarnings(project, native);
        const baseline = new Map(tree.entries(native.baseline.blocks).filter(({ node }) => !tree.isFolder(node))
          .map(({ node }) => [node.id, node.workspace]));
        for (const { node } of tree.entries(project.blocks)) {
          if (tree.isFolder(node)) continue;
          if (node.workspace.source !== baseline.get(node.id).source)
            assertCppSyntax(node.workspace.source, { blockId: node.id, label: 'Блок «' + node.name + '»' });
          const original = baseline.get(node.id).state.codeParts || [];
          const issues = [];
          for (const [index, part] of (node.workspace.state.codeParts || []).entries()) {
            if (part.source === original[index]?.source) continue;
            if (part.conditionType !== 'none') continue;
            const target = { blockId: node.id, kind: 'fragment', index, section: part.section,
              label: 'Блок «' + node.name + '» · ' + part.name };
            assertCppSyntax(part.source, target);
            const review = window.ino2ubiPlatformCompatibility.analyze(part.source, null, compat.profileForWorkspace(node.workspace), node.workspace);
            const errors = review.issues.filter(issue => issue.severity === 'error');
            rejectChecks(part.source, { errors: errors.map(issue => issue.message), issues: errors }, target);
            issues.push(...review.issues.filter(issue => !window.ino2ubiCppWarnings.has(issue.code) &&
              issue.code !== window.ino2ubiCStringCheck.code).map(issue => ({ ...issue, target })));
          }
          (result.platformIssues ??= []).push(...issues);
        }
        return { ...result, platformIssues: result.platformIssues || [] };
      }
      const platformIssues = nativeLibraryWarnings(project.reverseImport);
      const nativeLeaves = tree.entries(project.blocks).filter(entry => !tree.isFolder(entry.node)).map(entry => entry.node);
      for (const [index, node] of nativeLeaves.entries()) {
        const { source, state, core } = node.workspace;
        const target = { blockId: node.id, label: 'Блок «' + node.name + '»' };
        assertCppSyntax(source, target);
        const profile = compat.profileForWorkspace(node.workspace);
        const checker = window.ino2ubiPlatformCompatibility;
        const settings = { ...node.workspace, ...legacyLibrarySettings(state, native, node.id, profile, project.reverseImport) };
        const check = checker.analyze(source, state, profile, settings);
        const rejectErrors = (code, issues) => {
          const errors = issues.filter(issue => issue.severity === 'error');
          rejectChecks(code, { errors: errors.map(issue => issue.message), issues: errors }, target);
        };
        rejectErrors(source, check.issues);
        const emitted = result.checkedBlocks[index].workspace;
        if (emitted.source !== source) {
          assertCppSyntax(emitted.source, target);
          rejectErrors(emitted.source, checker.analyze(emitted.source, emitted.state, profile, settings).issues);
        }
        platformIssues.push(...check.issues.map(issue => ({ ...issue, target })));
      }
      return { ...result, platformIssues };
    }
    if (exporting) requireImportExport(project.reverseImport);
    const shared = project.shared;
    const platformIssues = [];
    const owners = new Map();
    function collect(result, source, target, core) {
      platformIssues.push(...(result.issues || []).map(issue => ({ ...issue, source: issue.source ?? source, target: issue.target ?? target })));
      for (const claim of result.claims || []) {
        const item = { ...claim, source: claim.source ?? source, target: claim.target ?? target };
        const key = core + '/' + claim.key;
        const previous = owners.get(key);
        if (!previous) {
          owners.set(key, item);
        } else if (item.target.blockId !== previous.target.blockId) {
          const line = previous.source.slice(0, previous.offset).split('\n').length;
          platformIssues.push({ ...item, code: 'PLATFORM-RESOURCE', severity: 'warning',
            message: item.name + ' может быть общим с «' + previous.target.label + '» (строка ' + line + ').',
            advice: 'Назначьте одного владельца общего ресурса или разведите таймеры, каналы и выводы.' });
        }
      }
    }
    if (exporting) {
      const leafEntries = tree.entries(project.blocks).filter(entry => !tree.isFolder(entry.node));
      const sharedTarget = { shared: true, label: 'Пакет «' + project.name + '»' };
      const usesEsp8266 = leafEntries.some(({ node }) => node.workspace.core === esp8266.target.core);
      const targets = new Map(leafEntries.map(({ node }) => {
        const profile = compat.profileForWorkspace(node.workspace);
        return [profile.id + '/' + (profile.controllerGroup || ''), { core: profile.core, ...compat.targetGroupSettings(profile) }];
      }));
      if (!targets.size) assertFragmentSyntax(shared, sharedTarget);
      for (const settings of targets.values())
        collect(assertFragmentSyntax(shared, sharedTarget, settings), '', sharedTarget, settings.core);
      if (usesEsp8266) rejectChecks('', esp8266.check('', { variables: shared.variables }), sharedTarget);
      for (const { node } of leafEntries) {
        const target = { blockId: node.id, label: 'Блок «' + node.name + '»' };
        assertCppSyntax(node.workspace.source, target);
        collect(assertFragmentSyntax(node.workspace.state, target, node.workspace), '', target, node.workspace.core);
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
            !compat.profileForWorkspace(ws))
          throw new Error(`Блок «${label}»: недопустимые настройки En, экземпляров или профиля Arduino Core.`);
        if (exporting && ws.source.trim()) {
          const parsed = ws.parsedSource === ws.source ? ws.state : window.parseArduinoCode(ws.source);
          const target = { blockId: node.id, label: `Блок «${label}»` };
          const checks = runChecks(ws.source, parsed, ws);
          rejectChecks(ws.source, checks, target);
          collect(checks, ws.source, target, ws.core);
        }
        if (exporting && (!ws.parsedSource || ws.parsedSource !== ws.source))
          throw new Error(`Разберите скетч блока «${label}».`);
        if (!ws.parsedSource) return [];
        return [{ ...professionalBuildOptions(ws.state, ws), name: node.name, source: ws.parsedSource, state: ws.state, diagnosticBlockId: node.id }];
      });
    }
    const blocks = leaves(project.blocks);
    if (!exporting && project.reverseImport?.blockers.length) return;
    if (exporting && !blocks.length) throw new Error('Добавьте в пакет хотя бы один блок.');
    let result;
    try {
      result = window.ino2ubiProfessional.build({ ...professionalBuildOptions(shared), name: project.name,
        parameters: shared.variables, removedSharedNames, blocks: blocks.length ? blocks : [{ name: 'Проверка общих настроек' }] });
    } catch (error) {
      if (reviewImport && project.reverseImport) {
        const archive = project.reverseImport;
        project.reverseImport = { ...archive, blockers: [...archive.blockers, 'Проверка генератором: ' + error.message] };
        return;
      }
      if (error.diagnosticTarget && error.diagnosticTarget.blockId == null) Object.assign(error.diagnosticTarget,
        { shared: true, label: `Пакет «${project.name}» · общая область` });
      throw error;
    }
    if (result.headers?.length) throw new Error('Экспорт пакета в один .ubi требует кода без дополнительных генерируемых заголовков.');
    return exporting ? { ...result, platformIssues } : result;
  }

  function buildExport(notifyDiagnostics = false, selectedId) {
    requireImportExport();
    let result;
    if (packageProject) {
      result = buildPackage(currentPackage(), { exporting: true, selectedId });
      if (notifyDiagnostics) showEsp32Diagnostics({
        issues: result.platformIssues, libraryReplacements: selectedLibraryReplacements(codeInput.value)
      }, codeInput.value);
    }
    else {
      const code = codeInput.value;
      if (!code.trim()) throw new Error('Вставьте код Arduino.');
      const review = fullEditIssues(code,state);
      if (review.length) throw new Error(review.join('\n') + '\nДопустимые предупреждения подтверждаются в интерфейсе. Неразрешённые участки требуют исправления INO.');
      assertCppSyntax(code);
      if (parsedSource !== code) {
        if (!activeImport() && hasRemoteXY(code)) {
          prepareRemoteWorkspace({ ...captureWorkspace(), parsedSource: code },
            remoteXYMode ? { previous: state, previousSource: parsedSource } : undefined);
        } else {
          const parsed = window.parseArduinoCode(code);
          rejectChecks(code, runChecks(code, parsed));
          buildStandalone(code, parsed);
        }
        throw new Error('Сначала нажмите «Парсить код» (после изменений тоже).');
      }
      const fragments = assertFragmentSyntax(state, {}, captureWorkspace());
      if (remoteXYMode && (allowMultipleInstances.checked || enableInput.checked || getCoreVersion() !== '2.0.17'))
        throw new Error('RemoteXY поддерживает один экземпляр, без En, только ESP32 Core 2.0.17.');
      const check = remoteXYMode ? remoteXYChecks(window.parseRemoteXYWiFi(code)) : runChecks(code, state);
      check.issues = mergeFragmentDiagnostics(check, fragments);
      if (notifyDiagnostics) showEsp32Diagnostics(check, code);
      rejectChecks(code, check);
      result = remoteXYMode ? buildRemoteWorkspace(captureWorkspace()) : buildProfessional(code, state);
    }
    const integrity = compat.inspectGeneratedXml(result.xml);
    if (!integrity.valid) throw new Error('Повреждены SIXX-ссылки: ' + JSON.stringify(integrity));
    if (result.hpp) throw new Error('Для блока требуется внешний заголовок .hpp. Экспорт одного .ubi невозможен.');
    return result;
  }

  function unchangedPublication() {
    const archive = activeImport();
    if (!archive) return null;
    const writer = window.ino2ubiNativePackage;
    const current = packageProject ? currentPackage() : null;
    if (workspaceExportIdentity || current?.exportIdentity ||
        current && tree.entries(current.blocks).some(({node})=>node.workspace?.exportIdentity)) return null;
    const native = writer.inspect(archive), workspace = captureWorkspace();
    if (!writer.unchangedStandalone(archive,workspace,current)) return null;
    requireImportExport();
    if (!compat.inspectGeneratedXml(native.result.source.xml).valid)
      throw new Error('Повреждены SIXX-ссылки исходного блока.');
    return {xml:native.result.source.xml,bytes:native.result.source.bytes.slice(),extension:'ubi',
      filename:workspace.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'') || 'Block',
      dependencies:[],warnings:['Сохранены исходные байты UBI без повторной генерации C++.']};
  }

  function preparePublishedExport(result) {
    const writer = window.ino2ubiNativePackage;
    const archive = activeImport(), native = writer.inspect(archive);
    const current = packageProject ? currentPackage() : null;
    const leafIdentities = current ? tree.entries(current.blocks).filter(({node})=>node.workspace?.exportIdentity)
      .map(({node})=>node.workspace.exportIdentity) : [];
    const singleLeaf = current && tree.entries(current.blocks).filter(({node})=>node.workspace).length===1;
    const saved = current ? current.exportIdentity || (singleLeaf ? leafIdentities[0] : undefined) : workspaceExportIdentity;
    const independent = saved || result.nativeModified || result.nativeMigration ||
      archive && !native.baseline || current?.roleReconstruction || leafIdentities.length || isFullEdit();
    if (!independent) return result;
    const source = native?.result || window.ino2ubiReverseParser.parse(result.bytes || window.ino2ubiProfessional.utf16le(result.xml));
    const reserve = [...(archive?.exportReserved || []),...(!singleLeaf && !saved ? leafIdentities.flatMap(identity=>
      [...identity.reserved,...identity.entries.map(entry=>entry[1])]) : [])];
    const original = writer.newExportIdentity(source,reserve);
    const identity = saved ? {...saved,reserved:[...new Set([...saved.reserved,...(native ? original.reserved : [])])]} : original;
    const nativeGraph = Boolean(result.nativeGraph || result.nativeMigration || native?.baseline && !current?.roleReconstruction);
    const prepared = writer.independentExport(result,identity,nativeGraph);
    if (current) packageProject = {...packageProject,exportIdentity:prepared.identity};
    else workspaceExportIdentity = prepared.identity;
    return prepared.output;
  }

  function buildCodePreview() {
    const { xml, warnings, nativeBlocks, professional, preserved, basic } = buildExport();
    if (basic) {
      const block = window.ino2ubiReverseParser.parse(window.ino2ubiProfessional.utf16le(xml)).blocks[0];
      const section = parts => parts.filter(part => part?.text).map(part => ({ name: block.name, text: part.text }));
      return { warnings, layout: { instance: { declare: section(block.code.declarations), function: section(block.code.functions), setup: section([block.code.setup]), loop: section([block.code.loop]) } } };
    }
    const layoutOptions = {nativeUuidProjection:activeImport()?.nativeUuidProjection === true};
    if (preserved) {
      const native = window.ino2ubiNativePackage.inspect(activeImport());
      if (editingPackageScope && window.ino2ubiNativePackage.specialArrayArchive(native.result))
        return { warnings, layout: reverseProject.nativeLayout(native.result, undefined, true, layoutOptions) };
      const block = native.result.blocks.find(item => item.key === activePackageBlock);
      if (block?.format === 'professional') return { warnings, layout: reverseProject.nativeLayout(native.result, block.sixxId, false, layoutOptions) };
    }
    if (professional) {
      const archived = window.ino2ubiReverseParser.parse(window.ino2ubiProfessional.utf16le(xml));
      const blockId = packageProject ? window.ino2ubiNativePackage.inspect(activeImport()).result.graph.nodes[activePackageBlock]?.id : archived.blocks[0]?.sixxId;
      return { warnings, layout: reverseProject.nativeLayout(archived, blockId, editingPackageScope, layoutOptions) };
    }
    if (nativeBlocks) {
      const blocks = preserved ? (editingPackageScope ? nativeBlocks :
        [nativeBlocks.find(block => block.key === activePackageBlock)].filter(Boolean)).filter(block => block.format === 'legacy') :
        (editingPackageScope ? nativeBlocks :
          [nativeBlocks[packageProject.blocks.findIndex(node => node.id === activePackageBlock)]].filter(Boolean));
      const section = select => blocks.flatMap(block => select(block.code).filter(part => part?.text).map(part =>
        ({ name: block.label || block.name, text: part.text })));
      return { warnings, layout: { instance: {
        declare: section(code => code.declarations), function: section(code => code.functions),
        setup: section(code => [code.setup]), loop: section(code => [code.loop])
      } } };
    }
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
    validateImportLinks(draft);
    const native = window.ino2ubiNativePackage.inspect(draft.reverseImport);
    if (native?.mode === 'professional') window.ino2ubiNativePackage.verifyProfessionalStructure(draft, native.baseline);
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
    renderImportInfo();
  }

  function togglePackageMode() {
    if (packageProject) leavePackageMode(singleWorkspace);
    else {
      const { reverseImport, ...workspace } = captureWorkspace();
      const blocks = !workspace.remote && workspace.parsedSource === workspace.source && workspace.source.trim()
        ? [{ id: 1, name: workspace.name, workspace }] : [];
      openPackageFile(parkedPackage?.project || { name: 'Мультиблок', layout: 'flat', blocks, shared: emptyWorkspace().state,
        ...(reverseImport && blocks.length && { reverseImport }) }, parkedPackage?.activeId);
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

  function openPackageFile(project, activeId, { saved = false } = {}) {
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
        const profile = ws.targetProfile === undefined ? compat.profileForCore(ws.core === undefined ? DEFAULT_ARDUINO_CORE : ws.core, ws.controllerGroup) : compat.profileForId(ws.targetProfile, ws.controllerGroup);
        if (!profile || (ws.core !== undefined && ws.core !== profile.core))
          throw new Error('Повреждён профиль Arduino Core блока «' + node.name + '».');
        const source = normalizeSource(ws.source);
        const origin = compat.sourcePlatformSettings(ws);
        const adaptation = restoreAdaptation(ws.adaptation);
        return { ...node, workspace: { ...ws, source, controllerGroup: undefined, sourceControllerGroup: undefined,
          exportIdentity:window.ino2ubiNativePackage.restoreExportIdentity(ws.exportIdentity),
          core: profile.core, ...(profile.core !== DEFAULT_ARDUINO_CORE && { targetProfile: profile.id }), ...compat.targetGroupSettings(profile),
          ...(saved && { platformReview: { mode: 'saved' } }),
          ...(!origin.sourcePlatform && saved && !project.reverseImport && !ws.reverseImport ? (adaptation ? compat.sourcePlatformSettings(adaptation.before) :
            originFromAnalysis(platformDetection.fromSource(source))) : origin),
          ...(adaptation && { adaptation }),
          description: ws.description ?? '',
          parsedSource: ws.parsedSource === null ? null : normalizeSource(ws.parsedSource),
          state: restoreParsedState(ws.state, ws.parsedSource) } };
      });
    }
    if (!project || typeof project.name !== 'string' || !project.name.trim()) throw new Error('Неверная структура проекта мультиблока.');
    if (project.reverseImport !== undefined) reverseProject.validateArchive(project.reverseImport);
    compat.validateProjectState(project.shared);
    const restored = { ...project, blocks: restoreNodes(project.blocks),
      exportIdentity:window.ino2ubiNativePackage.restoreExportIdentity(project.exportIdentity) };
    validateImportLinks(restored);
    buildPackage(restored, { reviewImport: true });
    if (!packageProject) singleWorkspace = captureWorkspace();
    packageProject = restored;
    activePackageBlock = null;
    const leaves = tree.entries(restored.blocks).filter(entry => !tree.isFolder(entry.node));
    selectPackageBlock((leaves.find(entry => entry.node.id === activeId) || leaves[0])?.node.id ?? null);
    packageEditor.refresh();
  }

  function validateImportLinks(project) {
    if (!project.reverseImport?.links.length) return;
    const ids = new Set(tree.entries(project.blocks).filter(entry => !tree.isFolder(entry.node)).map(entry => entry.node.id));
    for (const link of project.reverseImport.links) {
      if (!ids.has(link.from) || link.targets.some(id => !ids.has(id)))
        throw new Error('В пакете должны остаться связанные блоки UBI/UBL для вызова ' + link.symbol + '().');
    }
  }

  function loadPackageSketch(data) {
    if (activePackageBlock === null) throw new Error('Сначала добавьте или откройте блок пакета.');
    const source = normalizeSource(data.code);
    assertCppSyntax(source, { loaded: true });
    if (hasRemoteXY(source)) throw new Error('Скетч RemoteXY открывается в режиме одиночного блока.');
    const { leading_comment, draft, notices } = reconcileSketch(source, parsedSource, state);
    if (!['setup', 'loop'].every(name => draft.entry_points.includes(name))) throw new Error('Для блока нужны функции Arduino setup() и loop().');
    const { targetProfile, sourcePlatform, sourceProfile, sourceControllerGroup, controllerGroup, adaptation, ...previous } = captureWorkspace();
    const ws = { ...previous, source, parsedSource: source, state: draft,
      description: leading_comment || '', ...inferredPlatform(platformDetection.fromSource(source)) };
    const profile = compat.profileForWorkspace(ws);
    if (profile.core !== DEFAULT_ARDUINO_CORE) ws.targetProfile = profile.id;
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
    if (!editingPackageScope && packageProject && professionalRoleContext(currentPackage())) {
      const options = { state, buildOptions: professionalBuildOptions(), validateDraft: draft => {
        const staged = { ...currentPackage({ ...captureWorkspace(), state: draft }), roleReconstruction: true };
        buildProfessionalRoleCopy(staged);
        options.professionalRoleCopy = staged;
      } };
      return options;
    }
    return { state, buildOptions: professionalBuildOptions(),
      validateDraft: packageProject ? draft => {
        if (window.ino2ubiNativePackage.inspect(activeImport())?.mode === 'professional' && packageProject.roleReconstruction !== true)
          throw new Error('Параметры нативного Professional доступны только для чтения.');
        return buildProfessional(parsedSource, draft);
      } : undefined };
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

  function generationEditWorkspace(workspace,draft) {
    if (draft.nativeContainerPlan?.complete && (draft.nativeContainerPlan.editableQuotedStrings || draft.nativeContainerPlan.activeGeneration)) {
      const source=reverseProject.editPortableContainer(workspace.source,draft);
      const parsed=window.parseArduinoCode(source);
      if (parsed.nativeContainerPlan?.activeGeneration) assertCppSyntax(source);
      return {...workspace,source,parsedSource:source,state:{...workspace.state,...parsed}};
    }
    if (!draft.nativeGenerationProjection) return {...workspace,state:draft};
    if (JSON.stringify(workspace.state.defines)!==JSON.stringify(draft.defines))
      throw new Error('Изменение видимости #define в переносимой нативной проекции не подтверждено.');
    const source=reverseProject.editPortableGeneration(workspace.source,draft);
    const parsed=window.parseArduinoCode(source);
    const {draft:next,notices}=reconcileSketch(source,workspace.source,workspace.state,true,true);
    if (notices.length) throw new Error(notices.join(' '));
    Object.assign(next,{conditions:parsed.conditions,codeParts:parsed.codeParts,
      visibilityGroups:draft.visibilityGroups,commonCode:draft.commonCode,autoCommonCode:draft.autoCommonCode});
    for (const [name,info] of Object.entries(draft.variables)) if (next.variables[name]) {
      next.variables[name].condition=info.condition;
      next.variables[name].conditionType=info.conditionType;
    }
    return {...workspace,source,parsedSource:source,state:next};
  }

  const conditionEditor = window.createConditionEditor({
    getProject: () => editingPackageScope ? packageProject.shared :
      !remoteXYMode && parsedSource && parsedSource === codeInput.value ? state : null,
    buildPreview: buildCodePreview,
    saveProject: (previous, draft) => {
      const native = packageProject && window.ino2ubiNativePackage.inspect(activeImport());
      if (native?.mode === 'professional') {
        if (editingPackageScope || state !== previous || parsedSource !== codeInput.value)
          throw new Error('Общая область и условия нативного контейнера доступны только для чтения.');
        try {
          buildPackage(currentPackage({ ...captureWorkspace(), state: draft }), { exporting: true });
        } catch (nativeError) {
          if (!canIndependentEdit()) throw nativeError;
          const session = prepareIndependentEdit();
          const next = projectConditionEdit(previous,draft,session.copy.state);
          if (!next || fullEditIssues(session.copy.source,next).length)
            throw new Error(nativeError.message + ' Перенос условий в независимую реконструкцию не подтверждён.');
          const workspace = generationEditWorkspace(session.copy,next);
          assertFragmentSyntax(workspace.state,{},workspace);
          buildStandalone(workspace.source,workspace.state,workspace);
          session.copy = workspace;
          beginIndependentEdit(session);
          return;
        }
        state = draft;
        return;
      }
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
      if (draft.nativeGenerationProjection || draft.nativeContainerPlan?.editableQuotedStrings || draft.nativeContainerPlan?.activeGeneration) {
        const workspace = generationEditWorkspace(captureWorkspace(),draft);
        if (packageProject) buildPackage(currentPackage(workspace),{exporting:true});
        else buildStandalone(workspace.source,workspace.state,workspace);
        showWorkspace(workspace);
        return;
      }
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
    renderImportCodeView();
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
  renderPlatformReport();

  function downloadExport(selectedId) {
    try {
      btnGenerate.disabled = true;
      setStatus(packageProject && window.ino2ubiNativePackage.inspect(packageProject.reverseImport)?.baseline ?
        'Экспорт связанного пакета…' : 'Генерация Code Professional…');
      const result = unchangedPublication() || preparePublishedExport(buildExport(true, selectedId));
      const bytes = result.bytes || window.ino2ubiProfessional.utf16le(result.xml.replace(/\r?\n/g, '\r\n'));
      const filename = result.filename + '.' + (result.extension || 'ubi');
      downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), filename);
      setStatus('Файл ' + filename + ' создан.' +
        (result.dependencies.length ? ' Проверьте локальные заголовки: ' + result.dependencies.join(', ') + '.' : '') +
        (result.warnings?.length ? '\n' + result.warnings.join('\n') + '\n' : '') +
        ' Проверьте импорт и компиляцию в FLProg.');
    } catch (e) {
      if (activeImport() && e.exportRestriction) {
        showImportRestriction(e);
        setStatus(briefImportRestriction(e.message), true);
      } else {
        showDiagnosticFailure(e);
      }
    } finally {
      btnGenerate.disabled = false;
    }
  }
  btnGenerate.addEventListener('click', () => downloadExport());
  element('btnExportUbiSelection').addEventListener('click', () => downloadExport(activePackageBlock));

  const syntaxActions = [btnCheckEsp32, btnParse, btnParseRemoteXY, btnGenerate, btnLoad, fileIno, btnOpenUbi, fileUbi].filter(Boolean);
  syntaxActions.forEach(control => { control.disabled = true; });
  window.ino2ubiSyntax.initialize().then(() => {
    syntaxActions.forEach(control => { control.disabled = false; });
  });

  // Версия для расширения: PWA service worker не регистрируется.
})();
