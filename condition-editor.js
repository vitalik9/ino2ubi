(function (root) {
  'use strict';

  const sections = { declare: 'Declare', setup: 'Setup', loop: 'Loop', function: 'Functions' };
  const positions = { start: 'Начало', insert: 'Вставка', stop: 'Конец', neitral: 'Код функций' };
  const links = { and: 'И (AND)', or: 'ИЛИ (OR)' };
  const visibilityModes = { none:'Показывать всегда', true:'Показывать, если истинно', false:'Показывать, если ложно' };
  const contactLabels = { input:'Вход', output:'Выход' };
  const groupLabels = { source:'Источник значения', count:'Количество каналов' };

  function parameters(project) {
    return [
      ...Object.entries(project.variables).map(([name, info]) => ({ name, info })),
      ...project.defines.map((info, index) => ({ name: info.name, info, index }))
    ].filter(({ info }) => info.role === 'parameter');
  }

  function parameterLabel({ name, info }) {
    return info.alias && info.alias !== name ? `${info.alias} (${name})` : name;
  }

  function visibilityGroupIndex(project, name) {
    return (project.visibilityGroups || []).findIndex(group=>group.kind==='source'
      ? [group.input,group.valueParameter].includes(name)
      : [group.inputs,group.outputs,group.parameters].some(items=>items?.includes(name)));
  }

  function replaceAt(items, index, value) {
    if (index === undefined) return [...items, value];
    return items.flatMap((item, at) => at !== index ? [item] : value === undefined ? [] : [value]);
  }

  function mapBindings(project, change) {
    return {
      ...project,
      variables: Object.fromEntries(Object.entries(project.variables).map(([name, info]) => [name, change(info)])),
      defines: project.defines.map(change),
      codeParts: (project.codeParts || []).map(change)
    };
  }

  function createConditionEditor({ getProject, buildPreview, saveProject, scopes, setOptions,
    packageScope = () => false, inherited = () => null }) {
    const professional = root.ino2ubiProfessional;
    const el = id => document.getElementById(id);
    const controls = el('generationControls');
    const form = el('generationEditor');
    const message = el('generationStatus');
    const autoCommon = el('autoCommonCode');
    const layoutToggle = el('toggleCodeLayout');
    const layoutView = el('codeLayout');
    let displayedProject;
    const scopeOptions = () => Object.entries(scopes).filter(([key]) => !packageScope() || key === 'common');

    function status(text, error = false) {
      message.textContent = text;
      message.hidden = !text;
      message.classList.toggle('error', error);
      message.classList.toggle('success', !!text && !error);
    }

    function button(text, onClick) {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'btn btn-secondary';
      node.textContent = text;
      node.addEventListener('click', onClick);
      return node;
    }

    function field(parent, label, tag = 'input', value = '') {
      const row = document.createElement('div');
      row.className = 'form-row';
      const caption = document.createElement('label');
      const control = document.createElement(tag);
      caption.append(label, control);
      row.appendChild(caption);
      parent.appendChild(row);
      control.value = value;
      return control;
    }

    function checkbox(parent, label, value) {
      const control = field(parent, label);
      control.type = 'checkbox';
      control.checked = Boolean(value);
      return control;
    }

    function select(parent, label, options, value) {
      const control = field(parent, label, 'select');
      setOptions(control, options, value);
      return control;
    }

    function cancel() {
      form.before(message);
      form.hidden = true;
      form.replaceChildren();
      form.onsubmit = null;
    }

    function commit(project, makeDraft) {
      try {
        saveProject(project, makeDraft());
        refresh();
        status('Изменения сохранены.');
      } catch (error) {
        const [issue] = root.ino2ubiDiagnostics.fromError(error, '', { label: 'Код и условия' });
        status(`[${issue.code}] ${issue.origin}. ${issue.message}` +
          (issue.line == null ? '' : ` Строка ${issue.line}, столбец ${issue.column}.`) + ` ${issue.advice}`, true);
        const control = syntaxControl(issue.target);
        if (control && issue.offset != null && control.value === issue.source) message.append(' ', button('Перейти к коду', () => {
          control.focus();
          const length = issue.code === 'CPP-MISSING-SEMICOLON' ? 0 : 1;
          control.setSelectionRange(issue.offset, Math.min(issue.offset + length, control.value.length));
        }));
      }
    }

    function editor(project, title, create, onDelete) {
      cancel();
      status('');
      const heading = document.createElement('h3');
      heading.textContent = title;
      form.appendChild(heading);
      const makeDraft = create();
      const actions = document.createElement('div');
      actions.className = 'actions';
      const save = document.createElement('button');
      save.type = 'submit';
      save.className = 'btn btn-primary';
      save.textContent = 'Сохранить';
      if (makeDraft) actions.append(save);
      actions.append(button(makeDraft ? 'Отмена' : 'Закрыть', () => { cancel(); status(''); }));
      if (onDelete) actions.appendChild(button('Удалить', () => commit(project, onDelete)));
      form.append(message, actions);
      form.onsubmit = event => { event.preventDefault(); if (makeDraft) commit(project, makeDraft); };
      form.hidden = false;
      form.querySelector('input, select, textarea')?.focus();
    }

    function expression(parent, operands, initial, allowGroups) {
      const container = document.createElement('div');
      container.className = 'generation-expression';
      const rows = [];
      const expressions = document.createElement('div');
      container.appendChild(expressions);
      parent.appendChild(container);

      function comparison(row, item) {
        const fields = document.createElement('div');
        fields.className = 'generation-comparison';
        row.appendChild(fields);
        const parameter = select(fields, 'Параметр', []);
        const operator = select(fields, 'Сравнение', []);
        const value = field(fields, 'Значение', 'input', item.value ?? '');
        const flag = select(fields, 'Булево значение', [['false','false'], ['true','true']], String(item.value ?? false));
        const not = checkbox(fields, 'Отрицание', item.not);

        function refreshValue(selected = operator.value) {
          const options = operands().find(entry => entry.name === parameter.value)?.options;
          setOptions(operator, (options?.operators || []).map(op => [op, op]), selected);
          flag.closest('.form-row').hidden = options?.kind !== 'boolean';
          value.closest('.form-row').hidden = !options || options.kind === 'boolean';
          if (options?.kind === 'char') value.maxLength = 1;
          else value.removeAttribute('maxlength');
        }
        function refresh(selected = parameter.value, comparisonOperator = operator.value) {
          setOptions(parameter, [['','Выберите параметр'], ...operands().map(entry => [entry.name, parameterLabel(entry)])], selected);
          refreshValue(comparisonOperator);
        }
        parameter.addEventListener('change', () => refreshValue());
        refresh(item.parameter, item.operator || '==');
        return {
          refresh,
          read: () => ({ parameter: parameter.value, operator: operator.value,
            value: flag.closest('.form-row').hidden ? value.value : flag.value, not: not.checked })
        };
      }

      function add(item, link = 'and') {
        const row = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = item.parts ? 'Группа в скобках' : 'Подусловие';
        row.appendChild(legend);
        const connective = select(row, 'Связка с предыдущим', professional.conditionLinks.map(key => [key, links[key]]), link);
        const connectiveRow = connective.closest('.form-row');
        connectiveRow.hidden = rows.length === 0;
        let entry;
        if (item.parts) {
          const not = checkbox(row, 'Отрицание группы', item.not);
          const group = expression(row, operands, item.parts, false);
          entry = { refresh: group.refresh, read: () => ({ not: not.checked, parts: group.read() }) };
        } else entry = comparison(row, item);
        const record = { ...entry, connective, connectiveRow };
        rows.push(record);
        row.appendChild(button('Убрать', () => {
          rows.splice(rows.indexOf(record), 1);
          row.remove();
          if (rows.length) rows[0].connectiveRow.hidden = true;
        }));
        expressions.appendChild(row);
      }

      initial.forEach((item, index) => { if (index % 2 === 0) add(item, initial[index - 1]); });
      const actions = document.createElement('div');
      actions.className = 'actions';
      actions.appendChild(button('Добавить подусловие', () => add({})));
      if (allowGroups) actions.appendChild(button('Добавить группу', () => add({ parts: [{}, 'and', {}] })));
      container.appendChild(actions);
      return {
        refresh: () => rows.forEach(entry => entry.refresh()),
        read: () => rows.flatMap((entry, index) => index ? [entry.connective.value, entry.read()] : [entry.read()])
      };
    }

    function editCondition(project, index) {
      const items = project.conditions || [];
      const existing = items[index];
      editor(project, existing ? 'Редактирование условия' : 'Новое условие', () => {
        const name = field(form, 'Имя условия', 'input', existing?.name);
        const scope = select(form, 'Область условия', scopeOptions(), existing?.scope || 'instance');
        const parent = inherited();
        const allOperands = [...(parent ? parameters(parent) : []), ...parameters(project)].map(entry => ({ ...entry,
          options: professional.conditionOperandOptions(entry.info.type || 'String') })).filter(entry => entry.options);
        const operands = () => allOperands.filter(({ info }) => scope.value !== 'common' || info.scope === 'common');
        const parts = expression(form, operands, existing?.parts || [{}], true);
        scope.addEventListener('change', parts.refresh);
        return () => {
          const condition = { ...existing, name: name.value.trim(), scope: scope.value, parts: parts.read() };
          const draft = { ...project, conditions: replaceAt(items, index, condition) };
          return existing && existing.name !== condition.name
            ? mapBindings(draft, item => item.condition === existing.name ? { ...item, condition: condition.name } : item)
            : draft;
        };
      }, existing && (() => ({ ...project, conditions: replaceAt(items, index) })));
    }

    function binding(project, parent, existing, scope, modes) {
      const mode = select(parent, 'Режим условия', Object.entries(modes), existing.conditionType || 'none');
      const condition = select(parent, 'Условие', []);
      function refresh(selected = condition.value) {
        condition.closest('.form-row').hidden = mode.value === 'none';
        const allowed = [...(inherited()?.conditions || []), ...(project.conditions || [])]
          .filter(item => scope() !== 'common' || item.scope === 'common');
        setOptions(condition, [['','Выберите условие'], ...allowed.map(item => [item.name,item.name])], selected);
      }
      refresh(existing.condition);
      mode.addEventListener('change', () => refresh());
      return { refresh: () => refresh(), read: () => ({ conditionType: mode.value,
        condition: mode.value === 'none' ? undefined : condition.value }) };
    }

    function editFragment(project, index) {
      const items = project.codeParts || [];
      const existing = items[index];
      if (existing?.nativeReadOnly) {
        editor(project, 'Нативный фрагмент · ' + existing.name, () => {
          const hint = document.createElement('p');
          hint.textContent = [sections[existing.section], positions[existing.position],
            existing.condition && (existing.conditionType === 'false' ? 'Если ложно: ' : 'Если истинно: ') + existing.condition]
            .filter(Boolean).join(' · ');
          form.appendChild(hint);
          const source = field(form, 'Код C++ · только чтение', 'textarea', existing.source);
          source.readOnly = true;
          source.dataset.syntaxField = 'fragment';
        });
        return;
      }
      editor(project, existing ? 'Редактирование фрагмента' : 'Новый фрагмент', () => {
        const name = field(form, 'Имя фрагмента', 'input', existing?.name);
        const scope = select(form, 'Область фрагмента', scopeOptions(), existing?.scope || 'instance');
        const section = select(form, 'Секция', professional.codePartSections.map(key => [key,sections[key]]), existing?.section || 'loop');
        const position = select(form, 'Позиция', []);
        const source = field(form, 'Код C++', 'textarea', existing?.source);
        source.dataset.syntaxField = 'fragment';
        const attached = binding(project, form, existing || {}, () => scope.value,
          { none:'Вставлять всегда', true:'Вставлять, если истинно', false:'Вставлять, если ложно' });
        function refreshPosition(previous) {
          const allowed = professional.codePartPositions(scope.value, section.value);
          setOptions(position, allowed.map(key => [key,positions[key]]), allowed.includes(previous) ? previous : allowed.at(-1));
        }
        refreshPosition(existing?.position);
        section.addEventListener('change', () => refreshPosition(position.value));
        scope.addEventListener('change', () => { refreshPosition(position.value); attached.refresh(); });
        return () => ({ ...project, codeParts: replaceAt(items, index, { ...existing, name: name.value.trim(), scope: scope.value,
          section: section.value, position: position.value, source: source.value, ...attached.read() }) });
      }, existing && (() => ({ ...project, codeParts: replaceAt(items, index) })));
    }

    function editVisibility(project, entry) {
      const { name, info, index } = entry;
      const groupIndex=visibilityGroupIndex(project,name);
      if (groupIndex!==-1) {
        editVisibilityGroup(project,project.visibilityGroups[groupIndex].kind,groupIndex);
        return;
      }
      const isContact = info.role !== 'parameter';
      const label = isContact ? (info.role === 'input' ? 'входа' : 'выхода') : 'параметра';
      editor(project, `Видимость ${label} ${parameterLabel(entry)}`, () => {
        const attached = binding(project, form, info, () => isContact ? 'instance' : info.scope || 'instance', visibilityModes);
        return () => {
          const visibility = attached.read();
          if (visibility.conditionType !== 'none' && !visibility.condition)
            throw new Error(`Выберите условие видимости для ${label} «${name}».`);
          const updated = { ...info, ...visibility };
          return index === undefined ? { ...project, variables: { ...project.variables, [name]: updated } } :
            { ...project, defines: replaceAt(project.defines, index, updated) };
        };
      });
    }

    function editVisibilityGroup(project, kind, index) {
      const groups = project.visibilityGroups || [];
      const existing = groups[index];
      const entries = Object.entries(project.variables).map(([name,info])=>({name,info}));
      const byRole = role => entries.filter(({info})=>info.role===role);
      const allParameters=parameters(project);
      const localParameters = allParameters.filter(({info})=>(info.scope ?? 'instance')==='instance');
      const choices = items => items.map(entry=>[entry.name,parameterLabel(entry)]);
      editor(project, groupLabels[kind], () => {
        const name = field(form,'Имя группы','input',existing?.name);
        const controls = allParameters.filter(({info})=>{
          const operand=professional.conditionOperandOptions(info.type);
          return kind==='source' ? operand?.kind==='boolean' : operand?.operators.includes('>=');
        });
        const selector = select(form,'Параметр управления', [['','Выберите параметр'],...choices(controls)],existing?.selector);
        let members;
        const hint = document.createElement('p');
        hint.className = 'hint';
        if (kind==='source') {
          const valueParameter=select(form,'Параметр значения', [['','Выберите параметр'],...choices(localParameters)],existing?.valueParameter);
          const input=select(form,'Вход значения', [['','Выберите вход'],...choices(byRole('input'))],existing?.input);
          members=()=>({valueParameter:valueParameter.value,input:input.value});
          hint.textContent='False выбирает параметр, True выбирает вход. В коде укажите @value@ в месте подстановки.';
        } else {
          const fields=[['inputs','Входы',byRole('input')],['outputs','Выходы',byRole('output')],['parameters','Параметры каналов',localParameters]];
          const lists=fields.map(([key,label,items])=>{
            const control=field(form,label,'select');
            control.multiple=true;
            control.size=Math.max(2,Math.min(items.length,6));
            setOptions(control,choices(items));
            for (const option of control.options) option.selected=Boolean(existing?.[key]?.includes(option.value));
            return [key,control];
          });
          members=()=>Object.fromEntries(lists.map(([key,control])=>[key,Array.from(control.selectedOptions,option=>option.value)]));
          hint.textContent='Выберите элементы в списках с Ctrl или Shift. Порядок каналов соответствует объявлениям в скетче. Шаблон вставляется для каждого активного канала. Подстановки: @input@, @output@, @parameter@ и @index@.';
        }
        form.appendChild(hint);
        const section=select(form,'Секция',professional.codePartSections.map(key=>[key,sections[key]]),existing?.section || 'loop');
        const position=select(form,'Позиция',[]);
        function refreshPosition(previous) {
          const allowed=professional.codePartPositions('instance',section.value);
          setOptions(position,allowed.map(key=>[key,positions[key]]),allowed.includes(previous)?previous:allowed.at(-1));
        }
        refreshPosition(existing?.position);
        section.addEventListener('change',()=>refreshPosition(position.value));
        const source=field(form,'Шаблон C++','textarea',existing?.source);
        source.dataset.syntaxField = 'group';
        hint.textContent += ' Для управления только видимостью оставьте шаблон пустым.';
        function refreshCodeFields() {
          const empty=!source.value.trim();
          section.closest('.form-row').hidden=empty;
          position.closest('.form-row').hidden=empty;
        }
        source.addEventListener('input',refreshCodeFields);
        refreshCodeFields();
        return ()=>({...project,visibilityGroups:replaceAt(groups,index,{kind,name:name.value.trim(),selector:selector.value,
          ...(source.value.trim()?{section:section.value,position:position.value,source:source.value}:{}),...members()})});
      },existing && (()=>({...project,visibilityGroups:replaceAt(groups,index)})));
    }

    function editCommonCode(project) {
      const existing = project.commonCode || {};
      editor(project, 'Общий код', () => {
        const fields = professional.codePartSections.map(key => [key, field(form, sections[key], 'textarea', existing[key])]);
        for (const [key, input] of fields) input.dataset.syntaxField = key;
        const symbols = field(form, 'Общие имена C++ из Declare и Functions', 'input', (existing.symbols || []).join(', '));
        symbols.dataset.syntaxField = 'symbols';
        const hint = document.createElement('p');
        hint.className = 'hint';
        hint.textContent = 'Укажите имена через запятую. Генератор использует для них UUID мультиблока.';
        form.appendChild(hint);
        return () => {
          const commonCode = Object.fromEntries(fields.map(([key, input]) => [key, input.value]).filter(([, text]) => text.trim()));
          const names = [...new Set(symbols.value.split(/[\s,]+/).filter(Boolean))];
          if (names.length) commonCode.symbols = names;
          return { ...project, commonCode: Object.keys(commonCode).length ? commonCode : undefined };
        };
      });
    }

    function showLayout(open) {
      layoutView.hidden = !open;
      layoutToggle.textContent = open ? 'Скрыть распределение' : 'Показать распределение';
      layoutToggle.setAttribute('aria-expanded', String(open));
      if (!open) layoutView.replaceChildren();
    }

    function renderLayout() {
      layoutView.replaceChildren();
      try {
        const { layout, warnings } = buildPreview();
        for (const text of warnings || []) {
          const warning = document.createElement('p');
          warning.className = 'hint';
          warning.textContent = text;
          layoutView.appendChild(warning);
        }
        for (const section of professional.codePartSections) {
          const heading = document.createElement('h4');
          heading.textContent = sections[section];
          const row = document.createElement('div');
          row.className = 'code-layout-row';
          for (const scope of Object.keys(layout)) {
            const column = document.createElement('section');
            column.dataset.scope = scope;
            column.dataset.section = section;
            const caption = document.createElement('h4');
            caption.textContent = scopes[scope];
            column.appendChild(caption);
            if (!layout[scope][section].length) {
              const empty = document.createElement('p');
              empty.className = 'hint';
              empty.textContent = 'Нет кода';
              column.appendChild(empty);
            }
            for (const part of layout[scope][section]) {
              const details = document.createElement('details');
              const summary = document.createElement('summary');
              const mode = part.conditionType === 'true' ? 'если истинно' : 'если ложно';
              const condition = part.condition ? `${part.condition} (${mode})` : '';
              summary.textContent = [part.name, positions[part.position], condition].filter(Boolean).join(' · ');
              const pre = document.createElement('pre');
              pre.textContent = part.text;
              details.append(summary, pre);
              column.appendChild(details);
            }
            row.appendChild(column);
          }
          layoutView.append(heading, row);
        }
      } catch (error) {
        const warning = document.createElement('p');
        warning.className = 'status error';
        warning.textContent = 'Распределение недоступно. ' + error.message;
        layoutView.appendChild(warning);
      }
    }

    function list(id, entries, label, open, empty) {
      const target = el(id);
      target.replaceChildren();
      if (!entries.length) {
        const row = document.createElement('li');
        row.className = 'hint';
        row.textContent = empty;
        target.appendChild(row);
      }
      entries.forEach((entry, index) => {
        const row = document.createElement('li');
        const text = label(entry);
        const action = entry.nativeReadOnly ? 'Просмотреть' : 'Изменить';
        const edit = button(action, () => open(entry,index));
        edit.setAttribute('aria-label', action + ' ' + text);
        row.append(text, edit);
        target.appendChild(row);
      });
    }

    function refresh() {
      const project = getProject();
      if (displayedProject !== project) { cancel(); status(''); }
      displayedProject = project;
      controls.hidden = !project;
      el('generationUnavailable').hidden = Boolean(project);
      if (!project) { showLayout(false); return; }
      autoCommon.checked = project.autoCommonCode !== false;
      autoCommon.parentElement.hidden = packageScope() || Boolean(inherited());
      el('autoCommonCodeHint').hidden = autoCommon.parentElement.hidden;
      if (!layoutView.hidden) renderLayout();
      list('generationConditions', project.conditions || [], item => `${item.name} · ${scopes[item.scope || 'instance']}`,
        (_, index) => editCondition(project, index), 'Условий пока нет.');
      list('generationFragments', project.codeParts || [], item =>
        [item.name, sections[item.section], scopes[item.scope || 'instance'], item.condition].filter(Boolean).join(' · '),
        (_, index) => editFragment(project, index), 'Фрагментов пока нет.');
      const visibilityName=entry=>project.visibilityGroups?.[visibilityGroupIndex(project,entry.name)]?.name || entry.info.condition;
      list('generationVisibility', parameters(project), entry =>
        [parameterLabel(entry), scopes[entry.info.scope || 'instance'], visibilityName(entry)].filter(Boolean).join(' · '),
        entry => editVisibility(project, entry), 'В проекте пока нет пользовательских параметров.');
      const contacts = el('generationContactVisibility');
      contacts.parentElement.hidden = packageScope();
      if (!contacts.parentElement.hidden) {
        const entries = Object.entries(project.variables).filter(([,info]) => Object.hasOwn(contactLabels,info.role))
          .map(([name,info]) => ({name,info}));
        list(contacts.id, entries, entry =>
          [parameterLabel(entry), contactLabels[entry.info.role], visibilityName(entry)].filter(Boolean).join(' · '),
          entry => editVisibility(project, entry), 'В блоке пока нет входов и выходов.');
      }
      el('generationVisibilityGroupSettings').hidden = packageScope();
      if (!packageScope()) list('generationVisibilityGroups',project.visibilityGroups || [],
        group=>`${group.name} · ${groupLabels[group.kind]}`,
        (group,index)=>editVisibilityGroup(project,group.kind,index),'Групп пока нет.');
    }

    el('addGenerationCondition').onclick = () => {
      const project = getProject();
      if (project) editCondition(project);
    };
    el('addGenerationFragment').onclick = () => {
      const project = getProject();
      if (project) editFragment(project);
    };
    for (const [id,kind] of [['addValueSourceGroup','source'],['addChannelCountGroup','count']]) {
      el(id).onclick=()=>{
        const project=getProject();
        if (project && !packageScope()) editVisibilityGroup(project,kind);
      };
    }
    el('editCommonCode').onclick = () => {
      const project = getProject();
      if (project) editCommonCode(project);
    };
    autoCommon.onchange = () => {
      const project = getProject();
      if (!project) return;
      commit(project, () => ({ ...project, autoCommonCode: autoCommon.checked ? undefined : false }));
      autoCommon.checked = getProject().autoCommonCode !== false;
    };
    layoutToggle.onclick = () => {
      const project = getProject();
      if (!project) return;
      showLayout(layoutView.hidden);
      if (!layoutView.hidden) renderLayout();
    };
    function syntaxControl(target) {
      const key = target.kind === 'common' ? target.section : target.kind;
      return Array.from(form.querySelectorAll('[data-syntax-field]')).find(input => input.dataset.syntaxField === key);
    }
  
    function openDiagnosticField(target) {
      const project = getProject();
      if (!project) return null;
      if (target.kind === 'common') editCommonCode(project);
      if (target.kind === 'fragment') {
        const index = target.index ?? project.codeParts?.findIndex(part => part.name === target.name);
        if (index >= 0 && project.codeParts?.[index]) editFragment(project, index);
        else el('addGenerationFragment').focus();
      }
      if (target.kind === 'group' && project.visibilityGroups?.[target.index])
        editVisibilityGroup(project, project.visibilityGroups[target.index].kind, target.index);
      if (target.kind === 'condition') {
        const index = project.conditions?.findIndex(item => item.name === target.name);
        if (index >= 0) editCondition(project, index);
        else el('addGenerationCondition').focus();
      }
      if (target.kind === 'contact' || target.kind === 'parameterVisibility') {
        const entry = target.kind === 'contact' ?
          Object.hasOwn(contactLabels, project.variables[target.name]?.role) && { name: target.name, info: project.variables[target.name] } :
          parameters(project).find(item => item.name === target.name);
        if (entry) editVisibility(project, entry);
        else el('addGenerationCondition').focus();
      }
      const control = syntaxControl(target);
      control?.focus();
      return control;
    }

    return { refresh, openDiagnosticField };
  }

  root.createConditionEditor = createConditionEditor;
})(window);
