'use strict';

const assert = require('node:assert/strict');
const { loadProduction } = require('./lib/load');

async function main() {
  const win = loadProduction();
  try {
    await win.ino2ubiSyntax.initialize();
    const compat = win.ino2ubiCompat;
    const application = win.ino2ubiLibraryReplacementApply;
    const profile = compat.profileForCore('2.0.17');
    const other = compat.profileForCore('3.1.2');
    const sourceHeader = 'SyntheticMeter.h';
    const targetHeader = 'SyntheticNative.h';
    const supportHeader = 'SyntheticSupport.h';
    const unusedFile = 'SyntheticMeter/legacy.hex';
    const keepFile = 'Other/keep.hex';
    const apiCatalog = {
      [sourceHeader]: { methods: { SyntheticMeter: ['scale', 'unsafe'] }, functions: ['legacyOffset'], callbacks: {} }
    };
    const adapter = {
      id: 'isolatedAdapter',
      source: 'void serviceSynthetic() { nativePool(); }',
      service: 'serviceSynthetic'
    };
    function rule({ mode = 'adapter', active = true, compilation = 'passed', nativeAdapter = adapter,
      removeAttachments = [], scaleName = 'applyScale' } = {}) {
      const route = name => ({ active: name === mode && active, scope: 'library',
        compilation: { status: compilation, profiles: [profile.id] } });
      return {
        source: { header: sourceHeader, library: 'Synthetic meter', referenceVersion: 'test-v1' },
        native: { name: 'Synthetic native', headers: [targetHeader], flprog: '9.8.7' },
        profiles: [profile], modes: { direct: route('direct'), adapter: route('adapter'), manual: route('manual') },
        dependencies: { nativeHeaders: [targetHeader, supportHeader], checks: [],
          attachments: removeAttachments.length ? 'remove-verified' : 'preserve' },
        limits: 'Isolated test rule', service: mode === 'adapter' ? ['serviceSynthetic()'] : [],
        mappings: [
          { owner: 'SyntheticMeter', member: '$type', mode, execution: { name: 'SyntheticNative' } },
          { owner: 'SyntheticMeter', member: 'scale', mode, execution: { name: scaleName, arguments: [1, 0, 'true'] } },
          { owner: undefined, member: 'legacyOffset', mode, execution: { name: 'nativeOffset' } },
          { owner: 'SyntheticMeter', member: 'unsafe', mode, execution: { name: 'nativeUnsafe' } }
        ].map(item => ({ ...item, target: item.execution.name, requiresAdapter: mode === 'adapter',
          arguments: { detail: 'Isolated argument fixture' }, returns: { detail: 'Isolated result fixture' } })),
        execution: { header: targetHeader, includes: mode === 'adapter' ? [supportHeader] : [],
          ...(mode === 'adapter' && { adapter: nativeAdapter }), removeAttachments }
      };
    }
    const compare = use => ({ status: use.symbol === 'unsafe' ? 'partial' : use.confirmed ? 'compatible' : 'unconfirmed' });
    function engine(options, verification) {
      return application.createEngine({
        registry: { rules: { [sourceHeader]: rule(options) } }, apiCatalog, compare, verify: verification || prove
      });
    }
    function prove(project, { phase }) {
      const included = win.eval('cppIncludeHeaders')(project.code);
      const deps = (phase === 'before' ? included.includes(sourceHeader) :
        included.includes(targetHeader) && !included.includes(sourceHeader)) && project.settings.blockName === 'synthetic';
      return {
        providerVerified: true, completeUsage: true, dependenciesVerified: deps,
        attachmentGraphComplete: true, removableAttachments: [unusedFile],
        unreferencedAttachments: (project.attachmentReferences || []).includes(unusedFile) ? [] : [unusedFile]
      };
    }

    const source = [
      '#include <SyntheticMeter.h>', 'SyntheticMeter meter;',
      'const char *literalText = "meter.scale(1, 2)";',
      'const char *raw = R"X(legacyOffset(9))X";',
      'void setup() { meter.scale(1, 2); meter.scale(1, 2); /* meter.scale(2, 4); */ }',
      'void loop() { legacyOffset(3); }'
    ].join('\n');
    const make = code => compat.makeProject(code, win.parseArduinoCode(code),
      { targetProfile: profile.id, blockName: 'synthetic', blockDescription: 'unmodified settings', enableInput: true });
    const original = make(source);
    const bytes = JSON.stringify(original);
    const tx = engine();
    const prepared = tx.prepare(original, sourceHeader, profile);
    assert.ok(prepared.ok, JSON.stringify(prepared));
    assert.equal(prepared.plan.preview.profile.board, 'ESP32');
    assert.equal(JSON.stringify(original), bytes);
    const committed = tx.apply(original, prepared.plan, profile);
    assert.ok(committed.ok, JSON.stringify(committed));
    assert.notEqual(committed.project, original);
    assert.equal(committed.report.mode, 'adapter');
    assert.deepEqual(Array.from(committed.report.addedHeaders), [targetHeader, supportHeader]);
    assert.deepEqual(Array.from(committed.report.adapters), ['isolatedAdapter']);
    assert.deepEqual(Array.from(committed.report.services), ['serviceSynthetic']);
    assert.equal(committed.report.edits.filter(edit => edit.kind === 'arguments').length, 2);
    assert.match(committed.project.code, /#include <SyntheticNative\.h>\n#include <SyntheticSupport\.h>/);
    assert.match(committed.project.code, /SyntheticNative meter;/);
    assert.equal(committed.project.code.match(/meter\.applyScale\(2, 1, true\)/g).length, 2);
    assert.match(committed.project.code, /void loop\(\) \{\n  serviceSynthetic\(\);\n nativeOffset\(3\);/);
    assert.match(committed.project.code, /"meter\.scale\(1, 2\)"/);
    assert.match(committed.project.code, /R"X\(legacyOffset\(9\)\)X"/);
    assert.match(committed.project.code, /\/\* meter\.scale\(2, 4\); \*\//);
    assert.deepEqual(committed.project.settings, original.settings);
    assert.equal(JSON.stringify(original), bytes);
    assert.equal(tx.apply(original, prepared.plan).code, 'stale-plan');

    const direct = engine({ mode: 'direct' });
    const directPlan = direct.prepare(original, sourceHeader, profile);
    assert.ok(directPlan.ok, JSON.stringify(directPlan));
    const directResult = direct.apply(original, directPlan.plan);
    assert.ok(directResult.ok, JSON.stringify(directResult));
    assert.equal(directResult.report.mode, 'direct');
    assert.equal(directResult.report.adapters.length, 0);

    for (const options of [{ active: false }, { compilation: 'not-run' }]) {
      const refused = engine(options).prepare(original, sourceHeader, profile);
      assert.equal(refused.code, 'rule-blocked');
      assert.ok(refused.blockers.includes('automatic-mode-unverified'));
    }
    assert.equal(tx.prepare(original, sourceHeader, other).code, 'profile-mismatch');
    assert.equal(tx.prepare({ ...original, settings: { ...original.settings, targetProfile: other.id } }, sourceHeader).code, 'profile-mismatch');
    assert.equal(application.prepare(original, 'Arduino.h').code, 'rule-blocked');
    assert.equal(application.prepare(original, 'math.h').code, 'rule-blocked');
    assert.equal(application.prepare(original, 'Preferences.h').code, 'rule-blocked');
    assert.equal(application.prepare(original, 'AsyncMqttClient.h').code, 'rule-blocked');

    const fresh = tx.prepare(original, sourceHeader).plan;
    const stale = tx.apply({ ...original, code: source + '\n// changed' }, fresh);
    assert.equal(stale.code, 'stale-plan');
    assert.equal(tx.apply({ ...original, settings: { ...original.settings, enableInput: false } }, fresh).code, 'stale-plan');
    assert.equal(tx.apply(original, fresh, other).code, 'stale-plan');
    assert.equal(tx.apply(original, { ...fresh }).code, 'stale-plan');

    const rollback = engine({}, (project, context) => context.phase === 'after' ?
      { dependenciesVerified: false } : prove(project, context));
    const ready = rollback.prepare(original, sourceHeader);
    assert.ok(ready.ok);
    const failed = rollback.apply(original, ready.plan);
    assert.equal(failed.code, 'validation-failed');
    assert.equal(failed.project, undefined);
    assert.equal(failed.report, undefined);
    assert.equal(JSON.stringify(original), bytes);
    const invalidAdapter = engine({ nativeAdapter: { ...adapter, source: 'void serviceSynthetic( {' } });
    const badSyntax = invalidAdapter.prepare(original, sourceHeader);
    assert.ok(badSyntax.ok);
    assert.equal(invalidAdapter.apply(original, badSyntax.plan).code, 'validation-failed');
    assert.equal(JSON.stringify(original), bytes);

    for (const code of ['meter.mystery();', 'create().scale(1, 2);', 'meter.unsafe();']) {
      assert.equal(tx.prepare(make(source.replace('legacyOffset(3);', code)), sourceHeader).code, 'rule-blocked', code);
    }
    const sideEffects = make(source.replace('meter.scale(1, 2);', 'meter.scale(increment(), 2);'));
    assert.equal(tx.prepare(sideEffects, sourceHeader).code, 'argument-effects');
    const macro = make(source.replace('SyntheticMeter meter;', '#define VALUE 1\nSyntheticMeter meter;'));
    assert.equal(tx.prepare(macro, sourceHeader).code, 'opaque-source');
    const missingDependencies = engine({}, () => ({ providerVerified: true, completeUsage: true }));
    assert.ok(missingDependencies.prepare(original, sourceHeader).blockers.includes('dependencies-unverified'));
    let trusted = true;
    const recheck = engine({}, (project, context) => trusted ? prove(project, context) : {});
    const planned = recheck.prepare(original, sourceHeader);
    assert.ok(planned.ok);
    trusted = false;
    assert.equal(recheck.apply(original, planned.plan).code, 'rule-blocked');

    const withFiles = { ...original, attachments: [{ path: unusedFile, hex: '00017f80ff' }, { path: keepFile, hex: 'ac00ff' }] };
    const fileBytes = JSON.stringify(withFiles);
    const fileTx = engine({ removeAttachments: [unusedFile] });
    const filePlan = fileTx.prepare(withFiles, sourceHeader);
    assert.ok(filePlan.ok, JSON.stringify(filePlan));
    assert.equal(fileTx.apply({ ...withFiles, attachments: withFiles.attachments.map(file =>
      file.path === keepFile ? { ...file, hex: 'ab00ff' } : file) }, filePlan.plan).code, 'stale-plan');
    const fileCopy = fileTx.apply(withFiles, filePlan.plan);
    assert.ok(fileCopy.ok, JSON.stringify(fileCopy));
    assert.deepEqual(Array.from(fileCopy.report.removedAttachments), [unusedFile]);
    assert.deepEqual(JSON.parse(JSON.stringify(fileCopy.project.attachments)), [{ path: keepFile, hex: 'ac00ff' }]);
    assert.equal(JSON.stringify(withFiles), fileBytes);
    const referenced = { ...withFiles, attachmentReferences: [unusedFile] };
    const refs = fileTx.prepare(referenced, sourceHeader);
    assert.ok(refs.ok);
    assert.equal(fileTx.apply(referenced, refs.plan).code, 'attachment-referenced');
    assert.equal(referenced.attachments.length, 2);
    assert.ok(tx.prepare(withFiles, sourceHeader).blockers.includes('attachments-present'));
    assert.equal(fileTx.prepare({ ...withFiles, reverseImport: {} }, sourceHeader).code, 'native-graph-unverified');

    // Mount the production controls in a separate test host. The application
    // keeps its immutable production registry and never receives this engine.
    const host = win.document.createElement('section');
    win.document.body.appendChild(host);
    const productionBlocked = application.prepare(original, sourceHeader, profile);
    assert.equal(productionBlocked.code, 'rule-blocked');
    let displayed = original;
    let currentProfile = profile;
    let commits = 0;
    let undoCount = 0;
    const uiRule = rule({ mode: 'direct' });
    uiRule.modes.adapter = { ...uiRule.modes.direct };
    uiRule.execution.variants = { adapter: { adapter, includes: [supportHeader] } };
    const uiEngine = application.createEngine({
      registry: { rules: { [sourceHeader]: uiRule } }, apiCatalog, compare, verify: prove
    });
    function refresh() {
      host.replaceChildren();
      const usages = win.ino2ubiLibraryApiUsage.inspect(displayed.code, [sourceHeader], { apiCatalog, implicitArduino: false });
      const assessment = win.ino2ubiLibraryReplacementRules.assessRule(uiRule, currentProfile, {
        usages, directInclude: true, providerVerified: true, completeUsage: true, dependenciesVerified: true
      }, compare);
      const section = controls.render([assessment], { code: displayed.code, profile: currentProfile, files: [] });
      const report = controls.renderReport();
      if (section) host.appendChild(section);
      if (report) host.appendChild(report);
    }
    const controls = win.ino2ubiLibraryReplacementControls.create(win.document, {
      engine: uiEngine,
      read: () => ({ project: displayed, profile: currentProfile }),
      commit(project) {
        commits++;
        const previous = displayed;
        displayed = project;
        return () => { displayed = previous; undoCount++; };
      },
      refresh
    });
    const action = name => host.querySelector('[data-replacement-action="' + name + '"]');
    const chooseAdapter = () => {
      const modes = host.querySelector('[data-replacement-mode]');
      assert.ok(Array.from(modes.options).some(option => option.value === 'adapter'));
      modes.value = 'adapter';
      modes.dispatchEvent(new win.Event('change'));
      assert.equal(action('apply').disabled, false);
      assert.match(host.querySelector('[data-replacement-changes]').textContent, /SyntheticMeter\.h.*SyntheticNative\.h/);
    };
    refresh();
    assert.equal(action('apply').disabled, true);
    assert.match(host.querySelector('[data-replacement-compatibility]').textContent, /Synthetic meter.*Synthetic native.*Совместимый API/);
    const modeSelect = host.querySelector('[data-replacement-mode]');
    assert.ok(Array.from(modeSelect.options).some(option => option.value === 'direct'));
    modeSelect.value = 'direct';
    modeSelect.dispatchEvent(new win.Event('change'));
    assert.doesNotMatch(host.querySelector('[data-replacement-changes]').textContent, /serviceSynthetic/);
    action('apply').click();
    modeSelect.value = 'adapter';
    action('confirm').click();
    assert.equal(commits, 0);
    assert.match(host.querySelector('[data-replacement-status]').textContent, /Выбор изменился/);
    refresh();
    chooseAdapter();
    action('apply').click();
    assert.equal(commits, 0);
    assert.equal(JSON.stringify(displayed), bytes);
    action('cancel').click();
    action('confirm').click();
    assert.equal(commits, 0);
    action('apply').click();
    action('confirm').click();
    assert.equal(commits, 1);
    assert.match(displayed.code, /meter\.applyScale\(2, 1, true\)/);
    const history = host.querySelector('[data-replacement-report]');
    assert.match(history.textContent, /Замена выполнена.*SyntheticSupport\.h.*isolatedAdapter.*serviceSynthetic/s);
    action('undo').click();
    assert.equal(undoCount, 1);
    assert.equal(JSON.stringify(displayed), bytes);
    assert.equal(host.querySelector('[data-replacement-report]'), null);

    chooseAdapter();
    action('apply').click();
    displayed = { ...original, code: original.code + '\n// edited' };
    action('confirm').click();
    assert.equal(commits, 1);
    assert.match(host.querySelector('[data-replacement-status]').textContent, /Сформируйте план заново/);
    assert.equal(action('apply').disabled, true);
    displayed = original;
    refresh();
    chooseAdapter();
    action('apply').click();
    const previousConfirm = action('confirm');
    currentProfile = other;
    controls.invalidate();
    refresh();
    previousConfirm.click();
    assert.equal(action('apply').disabled, true);
    assert.match(host.querySelector('[data-replacement-status]').textContent, /версии Core/);
    assert.equal(commits, 1);
    currentProfile = profile;
    displayed = make(source.replace('legacyOffset(3);', 'meter.mystery();'));
    refresh();
    assert.equal(action('apply').disabled, true);
    assert.match(host.querySelector('[data-replacement-status]').textContent, /неподтверждённым типом, поставщиком или API/);
    displayed = original;
    uiRule.modes.direct.active = false;
    uiRule.modes.adapter.active = false;
    refresh();
    assert.equal(action('apply').disabled, true);
    assert.match(host.querySelector('[data-replacement-status]').textContent, /Автоматический режим.*не подтверждён/);
    console.log('PASS isolated direct and adapter transactions, revalidation, rollback and attachment proofs');
    console.log('PASS isolated diagnostics controls, mode selection, confirmation, report, undo and invalidation');
  } finally {
    win.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
