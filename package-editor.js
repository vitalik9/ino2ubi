(function (root) {
  'use strict';

  const isFolder = node => Array.isArray(node.blocks);
  function entries(nodes, parent = null) {
    return nodes.flatMap((node, index) => [
      { node, parent, index, siblings: nodes.length },
      ...(isFolder(node) ? entries(node.blocks, node.id) : [])
    ]);
  }

  function update(nodes, id, change) {
    return nodes.flatMap(node => node.id === id ? change(node) : [isFolder(node) ? { ...node, blocks: update(node.blocks, id, change) } : node]);
  }

  function insert(nodes, parent, node, index) {
    if (parent !== null) return update(nodes, parent, folder => [{ ...folder, blocks: insert(folder.blocks, null, node, index) }]);
    const next = [...nodes];
    next.splice(index ?? nodes.length, 0, node);
    return next;
  }

  function createPackageEditor({ getPackage, getActive, toggle, commit, openBlock, emptyBlock, editParameter, editGeneration }) {
    const el = id => document.getElementById(id);
    const status = el('packageStatus');
    const form = el('packageNodeEditor');
    const name = el('packageNodeName');
    const parent = el('packageNodeParent');
    const addFolder = el('addPackageFolder');
    let selected = null;

    function message(text, error = false) {
      status.textContent = text;
      status.classList.toggle('error', error);
    }

    function act(action) {
      try { action(); message(''); }
      catch (error) { message(error.message, true); }
    }

    function button(text, label, click) {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'btn btn-secondary parameter-properties';
      node.textContent = text;
      node.setAttribute('aria-label', label);
      node.onclick = () => act(click);
      return node;
    }

    function refresh() {
      const project = getPackage();
      el('togglePackage').textContent = project ? 'Режим одиночного блока' : 'Открыть конструктор мультиблока';
      el('packageControls').hidden = !project;
      if (!project) { selected = null; return; }
      el('packageName').value = project.name;
      const flat = project.layout === 'flat';
      addFolder.hidden = addFolder.disabled = flat;
      parent.closest('.form-row').hidden = flat;
      name.labels[0].textContent = flat ? 'Имя блока' : 'Имя блока или папки';
      const packageTree = el('packageTree');
      packageTree.setAttribute('aria-label', flat ? 'Блоки пакета' : 'Дерево пакета');
      const all = entries(project.blocks);
      const current = all.find(entry => entry.node.id === selected);
      if (!current) selected = null;
      const active = all.find(entry => entry.node.id === getActive());
      el('packageActiveBlock').textContent = active ? 'Редактируется блок «' + active.node.name + '».' : 'Добавьте блок и загрузите его Arduino-скетч.';
      function tree(list, nodes) {
        list.replaceChildren();
        for (const item of nodes) {
          const row = document.createElement('li');
          if (!isFolder(item)) {
            const open = button('Открыть', 'Открыть блок ' + item.name, () => { openBlock(item.id); selected = item.id; refresh(); });
            if (item.id === getActive()) open.setAttribute('aria-current', 'true');
            row.append(item.name, open);
          } else row.append(item.name);
          row.appendChild(button('Настроить', 'Настроить ' + item.name, () => { selected = item.id; refresh(); name.focus(); }));
          if (isFolder(item)) {
            const branch = document.createElement('ul');
            tree(branch, item.blocks);
            row.appendChild(branch);
          }
          list.appendChild(row);
        }
      }
      tree(packageTree, project.blocks);
      form.hidden = !current;
      if (current) {
        name.value = current.node.name;
        const forbidden = new Set([selected, ...(isFolder(current.node) ? entries(current.node.blocks).map(entry => entry.node.id) : [])]);
        parent.replaceChildren(new Option('Корень пакета', ''), ...all
          .filter(entry => isFolder(entry.node) && !forbidden.has(entry.node.id))
          .map(({ node }) => new Option(node.name, String(node.id))));
        parent.value = String(current.parent ?? '');
        el('packageMoveUp').disabled = current.index === 0;
        el('packageMoveDown').disabled = current.index === current.siblings - 1;
      }
      const list = el('packageParameters');
      list.replaceChildren();
      for (const [key, info] of Object.entries(project.shared.variables)) {
        const row = document.createElement('li');
        row.append(info.alias ? `${info.alias} (${key})` : key,
          button('Свойства', 'Свойства ' + key, () => editParameter(key)),
          button('Удалить', 'Удалить параметр ' + key, () => {
            const latest = getPackage();
            const variables = { ...latest.shared.variables };
            delete variables[key];
            commit({ ...latest, shared: { ...latest.shared, variables } });
          }));
        list.appendChild(row);
      }
    }

    function add(folder) {
      const project = getPackage();
      const flat = project.layout === 'flat';
      if (flat && folder) return;
      const all = entries(project.blocks);
      const chosen = all.find(entry => entry.node.id === selected);
      const destination = flat ? null : chosen && isFolder(chosen.node) ? chosen.node.id : chosen?.parent ?? null;
      const id = Math.max(0, ...all.map(entry => entry.node.id)) + 1;
      const node = folder ? { id, name: `Папка ${id}`, blocks: [] } : { id, name: `Блок ${id}`, workspace: emptyBlock() };
      commit({ ...project, blocks: insert(project.blocks, destination, node) }, folder ? getActive() : id);
      selected = id;
      refresh();
    }

    function changeNode(direction) {
      const project = getPackage();
      const all = entries(project.blocks);
      const current = all.find(entry => entry.node.id === selected);
      const destination = direction ? current.parent : project.layout !== 'flat' && parent.value ? Number(parent.value) : null;
      const updatedName = (direction ? current.node.name : name.value).trim();
      if (!updatedName) throw new Error('Укажите имя блока или папки.');
      const forbidden = isFolder(current.node) ? entries(current.node.blocks).map(entry => entry.node.id) : [];
      if (destination !== null && (destination === selected || forbidden.includes(destination) ||
          !all.some(entry => entry.node.id === destination && isFolder(entry.node))))
        throw new Error('Выберите доступную папку.');
      const index = destination === current.parent ? current.index + (direction || 0) : undefined;
      const blocks = insert(update(project.blocks, selected, () => []), destination, { ...current.node, name: updatedName }, index);
      commit({ ...project, blocks });
    }

    el('togglePackage').onclick = () => act(toggle);
    el('addPackageBlock').onclick = () => act(() => add(false));
    addFolder.onclick = () => act(() => add(true));
    el('packageName').onchange = () => act(() => {
      const value = el('packageName').value.trim();
      if (!value) throw new Error('Укажите название пакета.');
      commit({ ...getPackage(), name: value });
    });
    form.onsubmit = event => { event.preventDefault(); act(() => changeNode(0)); };
    el('packageMoveUp').onclick = () => act(() => changeNode(-1));
    el('packageMoveDown').onclick = () => act(() => changeNode(1));
    el('deletePackageNode').onclick = () => act(() => {
      const project = getPackage();
      const node = entries(project.blocks).find(entry => entry.node.id === selected).node;
      if (isFolder(node) && node.blocks.length && !root.confirm(`Удалить папку «${node.name}» со всем содержимым?`)) return;
      commit({ ...project, blocks: update(project.blocks, selected, () => []) });
    });
    el('addPackageParameter').onclick = () => act(() => editParameter(el('packageParameterKey').value.trim(), true));
    el('editPackageGeneration').onclick = () => act(editGeneration);
    return { refresh, message };
  }

  root.ino2ubiPackageEditor = { entries, update, isFolder, createPackageEditor };
})(window);
