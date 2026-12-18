/* Controls for the existing diagnostics section. Only the transaction engine can apply a plan. */
(function (root) {
  'use strict';
  const modeLabels = {
    direct: 'Прямое преобразование', adapter: 'Преобразование через адаптер',
    manual: 'Ручная адаптация · просмотр', info: 'Информационный просмотр'
  };

  function create(document, { engine, read, restriction = () => '', commit, refresh, notify = () => {} }) {
    const presentation = root.ino2ubiLibraryReplacementPreview;
    let generation = 0;
    let history;
    const make = (tag, text, css) => {
      const element = document.createElement(tag);
      if (text) element.textContent = text;
      if (css) element.className = css;
      return element;
    };
    function button(text, action, primary = false) {
      const element = make('button', text, 'btn ' + (primary ? 'btn-primary' : 'btn-secondary'));
      element.type = 'button';
      element.dataset.replacementAction = action;
      return element;
    }
    function field(label, select) {
      const row = make('div', '', 'form-row');
      const caption = make('label', label);
      caption.appendChild(select);
      row.appendChild(caption);
      return row;
    }
    function option(select, value, label) {
      const item = make('option', label);
      item.value = value;
      select.appendChild(item);
    }
    function list(label, values) {
      const wrapper = make('div');
      if (!values.length) return wrapper;
      const items = make('ul');
      values.forEach(value => items.appendChild(make('li', value)));
      wrapper.append(make('strong', label), items);
      return wrapper;
    }
    function diffs(edits) {
      const items = make('ul');
      for (const item of edits) {
        const row = make('li', item.line ? 'Строка ' + item.line + ' ' : '');
        row.append(make('code', item.before || '∅', 'diff-old'), document.createTextNode(' → '),
          make('code', item.after || '∅', 'diff-new'));
        items.appendChild(row);
      }
      return items;
    }

    function invalidate() {
      generation++;
      history = undefined;
    }

    function render(assessments, { profile, code, files }) {
      const current = ++generation;
      if (!assessments.length) return null;
      const alive = () => current === generation;
      const section = make('details', '', 'diagnostic-list');
      section.dataset.libraryReplacements = '';
      const title = make('summary', 'Предварительный план замены библиотек');
      const controls = make('div');
      controls.dataset.replacementControls = '';
      const libraries = make('select');
      libraries.dataset.replacementLibrary = '';
      const modes = make('select');
      modes.dataset.replacementMode = '';
      const compatibility = make('p', '', 'diagnostic-advice');
      compatibility.dataset.replacementCompatibility = '';
      const status = make('p', '', 'diagnostic-advice');
      status.role = 'status';
      status.dataset.replacementStatus = '';
      const preview = make('div');
      preview.dataset.replacementChanges = '';
      const applyButton = button('Применить замену', 'apply', true);
      const confirmation = make('div');
      confirmation.dataset.replacementConfirmation = '';
      confirmation.hidden = true;
      const confirm = button('Подтвердить замену', 'confirm', true);
      const cancel = button('Отмена', 'cancel');
      confirmation.append(make('p', 'Подтвердите применение показанных изменений к проекту.'), confirm, cancel);
      controls.append(field('Библиотека для замены', libraries), compatibility, field('Способ замены', modes), status,
        preview, applyButton, confirmation);
      section.append(title, controls);
      const byHeader = new Map(assessments.map(item => [item.header, item]));
      const cards = new Map();
      for (const assessment of assessments) {
        const { source } = assessment.rule;
        option(libraries, assessment.header, source.library + ' · ' + source.header);
        const card = presentation.render(document, presentation.build(assessment, profile, code, files), { showReasons: false });
        cards.set(assessment.header, card);
        section.appendChild(card);
      }

      let prepared = new Map();
      let pending;
      let reason = '';
      function showMode() {
        pending = undefined;
        confirmation.hidden = true;
        preview.replaceChildren();
        const plan = prepared.get(modes.value);
        applyButton.disabled = !plan;
        status.textContent = plan ? 'Предпросмотр для ' + modeLabels[plan.mode].toLowerCase() + '.' :
          reason || 'Выбран просмотр. Для применения выберите подтверждённый способ замены.';
        if (plan) preview.append(make('strong', 'Изменения в исходном коде'), diffs(plan.changes),
          list('Вложения к удалению после проверки', plan.removedAttachments));
      }
      function selectLibrary(reveal = false) {
        if (!alive()) return;
        const assessment = byHeader.get(libraries.value);
        if (!assessment) return;
        prepared = new Map();
        modes.replaceChildren();
        const model = assessment.rule;
        const labels = root.ino2ubiLibraryApiCompatibility.labels;
        const statuses = [...new Set(assessment.matches.map(item => labels[item.comparison?.status || 'unconfirmed']))];
        compatibility.textContent = model.source.library + ' → ' + (model.native.name || 'родной аналог не подтверждён') +
          '. ' + (statuses.join(' · ') || labels.unconfirmed) + '.';
        const fallback = assessment.manualReview ? 'manual' : 'info';
        option(modes, fallback, modeLabels[fallback]);
        const failure = restriction();
        const reasons = [...(failure ? [failure] : []), ...presentation.explain(assessment.blockers)];
        if (assessment.automatic && !failure) {
          const context = read();
          for (const kind of ['direct', 'adapter']) {
            if (!model.modes[kind]?.active) continue;
            const result = engine.prepare(context.project, assessment.header, context.profile, kind);
            if (result.ok) {
              prepared.set(kind, result.plan);
              option(modes, kind, modeLabels[kind]);
            } else reasons.push(result.message, ...presentation.explain(result.blockers));
          }
        }
        reason = prepared.size ? '' : [...new Set(reasons)].filter(Boolean).join(' ');
        modes.disabled = modes.options.length < 2;
        if (reveal) cards.get(assessment.header).open = true;
        showMode();
      }
      libraries.addEventListener('change', () => selectLibrary(true));
      modes.addEventListener('change', () => { if (alive()) showMode(); });
      applyButton.addEventListener('click', () => {
        if (!alive() || !prepared.has(modes.value)) return;
        pending = prepared.get(modes.value);
        confirmation.hidden = false;
        confirm.focus();
      });
      cancel.addEventListener('click', () => {
        pending = undefined;
        confirmation.hidden = true;
        applyButton.focus();
      });
      confirm.addEventListener('click', () => {
        const plan = pending;
        if (!alive() || confirmation.hidden || !plan) return;
        pending = undefined;
        confirmation.hidden = true;
        if (plan !== prepared.get(modes.value) || plan.header !== libraries.value) {
          prepared.clear();
          reason = 'Выбор изменился. Сформируйте предпросмотр заново.';
          showMode();
          return;
        }
        const failure = restriction();
        if (failure) {
          prepared.clear();
          reason = failure;
          showMode();
          return;
        }
        const context = read();
        const result = engine.apply(context.project, plan, context.profile);
        if (!result.ok) {
          prepared.clear();
          reason = [result.message, ...presentation.explain(result.blockers)].join(' ');
          showMode();
          return;
        }
        try {
          const undo = commit(result.project);
          history = { undo, report: result.report, fingerprint: JSON.stringify(read().project) };
          prepared.clear();
          applyButton.disabled = true;
          refresh();
        } catch (error) {
          prepared.clear();
          reason = error.message;
          showMode();
        }
      });
      selectLibrary();
      return section;
    }

    function renderReport() {
      if (!history) return null;
      const entry = history;
      const container = make('div');
      container.dataset.replacementReport = '';
      const { report } = entry;
      const undo = button('Отменить замену', 'undo');
      const status = make('p', '', 'diagnostic-advice');
      status.role = 'status';
      container.append(make('strong', 'Замена выполнена · ' + report.header),
        make('p', modeLabels[report.mode] + ' · ' + report.profile.board + ' Core ' + report.profile.core),
        diffs(report.edits), list('Добавленные заголовки', report.addedHeaders),
        list('Адаптеры', report.adapters), list('Обслуживание', report.services),
        list('Удалённые вложения', report.removedAttachments), undo, status);
      undo.addEventListener('click', () => {
        if (history !== entry) return;
        if (restriction() || JSON.stringify(read().project) !== entry.fingerprint) {
          undo.disabled = true;
          status.textContent = 'Код или настройки изменились. Отмена недоступна.';
          return;
        }
        try {
          entry.undo();
          history = undefined;
          refresh();
          notify('Замена библиотеки отменена.');
        } catch (error) {
          status.textContent = error.message;
        }
      });
      return container;
    }

    return Object.freeze({ render, renderReport, invalidate });
  }
  root.ino2ubiLibraryReplacementControls = Object.freeze({ create });
})(window);
