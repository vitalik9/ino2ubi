/* Transactional application against a serialized project snapshot. No UI or disk I/O. */
(function (root) {
  'use strict';
  const production = root.ino2ubiLibraryReplacementRules;
  const informational = new Set(['Arduino.h', 'math.h', 'Preferences.h']);
  const identifier = /^[A-Za-z_]\w*$/;
  const literal = /^(?:\d+[uUlL]*|true|false|nullptr)$/;
  const headerName = /^(?:[\w-]+\/)*[\w.-]+\.(?:h|hpp)$/;
  const include = /^#\s*include\s*<([\w./-]+)>\s*$/;
  const sameProfile = (a, b) => a && b && a.id === b.id && a.board === b.board && a.core === b.core;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function deny(code, message, blockers = []) {
    throw Object.assign(new Error(message), { code, blockers });
  }
  function snapshot(value) {
    return JSON.stringify(value, (_, item) => {
      if (item === null || typeof item === 'string' || typeof item === 'boolean' ||
          (typeof item === 'number' && Number.isFinite(item)) ||
          (typeof item === 'object' && (Array.isArray(item) || Object.prototype.toString.call(item) === '[object Object]')))
        return item;
      deny('invalid-project', 'Для применения нужна сериализуемая копия проекта.');
    });
  }
  const clone = value => JSON.parse(snapshot(value));
  const unchangedGraph = project => !project.package && !project.reverseImport && !project.adaptation;
  const hasExtraCode = parsed => Boolean(parsed.commonCode || parsed.codeParts?.length || parsed.visibilityGroups?.length);
  const parse = source => root.parseArduinoCode(source);
  const validSyntax = source => root.ino2ubiSyntax.withTree(source, () => true) === true;
  const edit = (source, start, end, after, kind) => ({ start, end, before: source.slice(start, end), after, kind });

  function sourceStructure(source) {
    const directives = cppDirectives(source);
    const headers = directives.map(directive => ({ directive, name: include.exec(directive.raw)?.[1] }));
    const tokens = cppTokens(maskCppDirectives(maskNonCode(source), directives));
    if (headers.some(({ name, directive }) => !name || directive.depth || directive.multiline ||
        (tokens[0] && directive.position > tokens[0].pos)))
      deny('opaque-source', 'Для замены нужны однозначные прямые заголовки до пользовательского кода.');
    return { headers, tokens };
  }

  function attachmentPaths(project) {
    const records = project.attachments ?? [];
    if (!Array.isArray(records) || records.some(file => !file || typeof file.path !== 'string' ||
        !/^[\w.-]+(?:\/[\w.-]+)*$/.test(file.path) || file.path.split('/').some(part => part === '..' || part === '.') ||
        typeof file.hex !== 'string' || !/^(?:[0-9a-f]{2})*$/i.test(file.hex)) ||
        new Set(records.map(file => file.path)).size !== records.length)
      deny('invalid-attachments', 'Не удалось однозначно учесть файлы копии проекта.');
    return records.map(file => file.path);
  }

  function argumentEdit(source, use, order) {
    const args = use.arguments;
    if (!Array.isArray(order) || !args || !use.argumentSpan)
      deny('unknown-arguments', 'Аргументы вызова не удалось сопоставить.');
    const indexes = order.filter(Number.isInteger);
    if (indexes.length !== args.length || new Set(indexes).size !== args.length ||
        indexes.some(index => index < 0 || index >= args.length) ||
        order.some(part => !Number.isInteger(part) && (typeof part !== 'string' || !literal.test(part))))
      deny('unknown-arguments', 'Правило должно сохранить каждый аргумент ровно один раз.');
    const texts = args.map(arg => source.slice(arg.start, arg.end));
    if (indexes.some((index, pos) => index !== pos) && !texts.every(value => literal.test(value)))
      deny('argument-effects', 'Порядок вычисляемых аргументов нельзя менять автоматически.');
    const { start, end } = use.argumentSpan;
    if (source[start - 1] !== '(' || source[end] !== ')')
      deny('unknown-arguments', 'Позиция списка аргументов не подтверждена.');
    return edit(source, start, end, order.map(part => Number.isInteger(part) ? texts[part] : part).join(', '), 'arguments');
  }

  function sourceEdits(source, structure, assessment, execution) {
    const { header, rule, matches, mode } = assessment;
    const { headers, tokens } = structure;
    const original = headers.find(item => item.name === header).directive;
    const target = execution.header;
    const includes = execution.includes ?? [];
    const newHeaders = [target, ...includes];
    if (new Set(newHeaders).size !== newHeaders.length || newHeaders.some(name => typeof name !== 'string' ||
        !headerName.test(name) || !rule.dependencies.nativeHeaders.includes(name)) ||
        !rule.native.headers.includes(target) || target === header || headers.some(item => item.name === target))
      deny('header-conflict', 'Родной заголовок или зависимость не подтверждены.');
    const start = original.position + original.source.indexOf('<' + header + '>') + 1;
    if (source.slice(start, start + header.length) !== header)
      deny('header-conflict', 'Позиция исходного заголовка не подтверждена.');
    const edits = [edit(source, start, start + header.length, target, 'header')];
    const mapped = new Set();
    const symbols = new Set(rule.mappings.flatMap(item => [item.owner, item.member]).filter(name => identifier.test(name || '')));
    for (const { use, mapping } of matches) {
      // The object keeps its name. Its type has a separate Tree-sitter occurrence.
      if (use.kind === 'object') continue;
      const operation = mapping.execution;
      if (!operation || !identifier.test(operation.name || '') ||
          source.slice(use.offset, use.endOffset) !== use.symbol)
        deny('unknown-occurrence', 'Исполняемое преобразование для использования API не подтверждено.');
      mapped.add(use.offset);
      if (operation.name !== use.symbol)
        edits.push(edit(source, use.offset, use.endOffset, operation.name, use.kind));
      if (operation.arguments)
        edits.push(argumentEdit(source, use, operation.arguments));
    }
    if (tokens.some(token => symbols.has(token.text) && !mapped.has(token.pos)))
      deny('uncovered-occurrence', 'Есть употребление исходного API без однозначной привязки к правилу.');

    const newline = /\r\n/.test(source) ? '\r\n' : '\n';
    const dependencies = includes.filter(name => !headers.some(item => item.name === name));
    const adapter = execution.adapter;
    if ((mode === 'adapter') !== Boolean(adapter) || (adapter &&
        (!identifier.test(adapter.id || '') || typeof adapter.source !== 'string' || !adapter.source.trim())))
      deny('adapter-unverified', 'Для выбранного режима нужен подтверждённый адаптер.');
    if (dependencies.length || adapter) {
      const last = source.indexOf('\n', headers.at(-1).directive.position);
      const where = last < 0 ? source.length : last + 1;
      const lines = dependencies.map(name => '#include <' + name + '>');
      if (adapter) lines.push(adapter.source.trim().replace(/\r?\n/g, newline));
      edits.push(edit(source, where, where, (last < 0 ? newline : '') + lines.join(newline) + newline, 'support'));
    }
    if (adapter?.service) {
      const loops = root.ino2ubiSyntax.withTree(source, tree => tree.namedChildren.filter(node => {
        const declarator = node.childForFieldName('declarator');
        return node.type === 'function_definition' && node.childForFieldName('type')?.text === 'void' &&
          declarator?.childForFieldName('declarator')?.text === 'loop' &&
          declarator.childForFieldName('parameters')?.namedChildCount === 0;
      }).map(node => node.childForFieldName('body')?.startIndex)) || [];
      const [body] = loops;
      if (!identifier.test(adapter.service) || loops.length !== 1 || source[body] !== '{' ||
          tokens.some(token => token.text === adapter.service))
        deny('service-conflict', 'Место обслуживания адаптера в loop() не подтверждено.');
      edits.push(edit(source, body + 1, body + 1, newline + '  ' + adapter.service + '();' + newline, 'service'));
    }
    const ordered = edits.filter(item => item.before !== item.after).sort((a, b) => a.start - b.start || a.end - b.end);
    if (ordered.some((item, i) => i && (item.start < ordered[i - 1].end ||
        (item.start === ordered[i - 1].start && item.end === ordered[i - 1].end))))
      deny('overlap', 'Преобразования затрагивают одну и ту же часть кода.');
    return { edits: ordered, addedHeaders: [target, ...dependencies], adapter: adapter?.id, service: adapter?.service };
  }

  function createEngine({ registry = production, apiCatalog, compare, verify = () => ({}) } = {}) {
    const plans = new WeakMap();
    const isolated = registry !== production;
    const verifyCopy = (project, rule, profile, phase) => verify(clone(project), { rule, profile, phase }) || {};

    function evaluate(project, header, selected, requestedMode) {
      const canonical = root.ino2ubiCompat.profileForId(project?.settings?.targetProfile);
      const profile = selected || canonical;
      if (!sameProfile(profile, canonical))
        deny('profile-mismatch', 'Целевая плата и версия Core изменились или не подтверждены.');
      if (!Object.hasOwn(registry.rules, header) || informational.has(header) ||
          (isolated && Object.hasOwn(production.rules, header)))
        deny('rule-blocked', 'Для исходного заголовка нет разрешённого правила замены.');
      const rule = registry.rules[header];
      if (rule.source.header !== header)
        deny('rule-blocked', 'Запрошенный заголовок не совпадает с исходным заголовком правила.');
      if (!rule.profiles.some(candidate => sameProfile(candidate, profile)))
        deny('profile-mismatch', 'Правило не проверено для выбранной платы и версии Core.');
      if (!unchangedGraph(project))
        deny('native-graph-unverified', 'Безопасность перестройки нативного или связанного проекта не подтверждена.');
      if (project.format !== 'ino2ubi-project-v1' || project.version !== 1 || typeof project.code !== 'string' ||
          hasExtraCode(project.parsed || {}) || (Object.hasOwn(project, 'parsedSource') && project.parsedSource !== project.code))
        deny('invalid-project', 'Нужен синхронизированный одиночный проект с проверяемым кодом.');
      if (!rule.execution)
        deny('rule-blocked', 'У правила нет подтверждённого исполняемого описания.', ['automatic-mode-unverified']);
      const source = project.code;
      if (!validSyntax(source)) deny('invalid-source', 'Синтаксис исходника не подтверждён.');
      const parsed = parse(source);
      if (!same(parsed, project.parsed))
        deny('editor-state-unverified', 'Сохранение редакторских правок метаданных при замене не подтверждено.');
      const structure = sourceStructure(source);
      const directInclude = structure.headers.filter(item => item.name === header).length === 1;
      const usages = root.ino2ubiLibraryApiUsage.inspect(source, [header], {
        board: profile.board, implicitArduino: false, allOccurrences: true, apiCatalog
      });
      const paths = attachmentPaths(project);
      const remove = rule.execution.removeAttachments ?? [];
      if (!Array.isArray(remove) || new Set(remove).size !== remove.length || remove.some(path => !paths.includes(path)))
        deny('attachment-unverified', 'Вложение для удаления не найдено однозначно.');
      const proof = verifyCopy(project, rule, profile, 'before');
      const attachmentsVerified = remove.length > 0 && proof.attachmentGraphComplete === true &&
        Array.isArray(proof.removableAttachments) && remove.every(path => proof.removableAttachments.includes(path));
      const assessment = production.assessRule(rule, profile, {
        usages, directInclude, hasAttachments: paths.length > 0, attachmentsVerified,
        providerVerified: proof.providerVerified === true, completeUsage: proof.completeUsage === true,
        dependenciesVerified: proof.dependenciesVerified === true, requestedMode
      }, compare);
      if (!assessment.automatic || !['direct', 'adapter'].includes(assessment.mode))
        deny('rule-blocked', 'Автоматическое применение правила запрещено.', assessment.blockers);
      const changes = sourceEdits(source, structure, assessment, {
        ...rule.execution, ...rule.execution.variants?.[assessment.mode]
      });
      return { rule, profile, assessment, remove, ...changes };
    }

    function attempt(work) {
      try { return work(); }
      catch (error) {
        return { ok: false, code: error.code || 'transaction-error', message: error.message || String(error),
          blockers: error.blockers || [] };
      }
    }
    const fingerprint = next => snapshot([next.assessment.mode, next.edits, next.remove]);
    function prepare(project, header, selected, requestedMode) {
      return attempt(() => {
        const baseline = snapshot(project);
        const original = JSON.parse(baseline);
        const next = evaluate(original, header, selected, requestedMode);
        const preview = root.ino2ubiLibraryReplacementPreview.build(next.assessment, next.profile, original.code,
          original.attachments || []);
        const changes = Object.freeze(next.edits.map(item => Object.freeze({ ...item,
          line: original.code.slice(0, item.start).split('\n').length })));
        const plan = Object.freeze({ header, profile: Object.freeze({ ...next.profile }), mode: next.assessment.mode, preview,
          changes, removedAttachments: Object.freeze([...next.remove]) });
        plans.set(plan, { baseline, signature: fingerprint(next) });
        return { ok: true, plan };
      });
    }
    function apply(project, plan, selected) {
      return attempt(() => {
        const saved = plans.get(plan);
        if (!saved || snapshot(project) !== saved.baseline || (selected && !sameProfile(plan.profile, selected)))
          deny('stale-plan', 'Проект или профиль изменились. Сформируйте план заново.');
        const draft = JSON.parse(saved.baseline);
        const next = evaluate(draft, plan.header, selected, plan.mode);
        if (fingerprint(next) !== saved.signature) deny('stale-plan', 'Условия или состав преобразований изменились.');
        draft.code = root.ino2ubiQuickFix.applyEdits(draft.code, next.edits);
        if (draft.code === null || !validSyntax(draft.code))
          deny('validation-failed', 'Изменённый код не прошёл проверку синтаксиса и защищённых литералов.');
        draft.parsed = JSON.parse(JSON.stringify(parse(draft.code)));
        root.ino2ubiCompat.validateProjectState(draft.parsed);
        if (Object.hasOwn(draft, 'parsedSource')) draft.parsedSource = draft.code;
        const proof = verifyCopy(draft, next.rule, next.profile, 'after');
        if (proof.dependenciesVerified !== true)
          deny('validation-failed', 'Зависимости полученной копии не подтверждены.');
        if (next.remove.length) {
          if (proof.attachmentGraphComplete !== true || !Array.isArray(proof.unreferencedAttachments) ||
              !next.remove.every(path => proof.unreferencedAttachments.includes(path)))
            deny('attachment-referenced', 'Сохранены вложения с неподтверждённым отсутствием ссылок.');
          draft.attachments = draft.attachments.filter(file => !next.remove.includes(file.path));
          if (verifyCopy(draft, next.rule, next.profile, 'final').dependenciesVerified !== true)
            deny('validation-failed', 'Проверка зависимостей после удаления вложений не пройдена.');
        }
        plans.delete(plan);
        return { ok: true, project: draft, report: {
          header: plan.header, profile: plan.profile, mode: next.assessment.mode, edits: plan.changes,
          addedHeaders: next.addedHeaders, adapters: next.adapter ? [next.adapter] : [],
          services: next.service ? [next.service] : [], removedAttachments: next.remove
        } };
      });
    }
    return Object.freeze({ prepare, apply });
  }

  root.ino2ubiLibraryReplacementApply = Object.freeze({ ...createEngine(), createEngine });
})(window);
