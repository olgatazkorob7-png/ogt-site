/*
 * Калькулятор пирога стены — интерфейс.
 * Расчётная часть: assets/js/wall-calc-engine.js (WallCalc).
 * Работает без макросов и без сервера, данные хранятся в localStorage браузера.
 */
(function () {
  'use strict';

  const Calc = window.WallCalc;
  if (!Calc) {
    console.error('Не загружено расчётное ядро WallCalc.');
    return;
  }

  const STORAGE_KEY = 'ogt-wall-calc-v1';
  const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nfQty = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
  const nfArea = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

  let state = loadState() || Calc.createDefaultState();
  let saveTimer = null;
  let saveAvailable = true;

  const $ = function (id) { return document.getElementById(id); };
  const dom = {
    objectInputs: Array.prototype.slice.call(document.querySelectorAll('[data-object]')),
    openingsBody: $('openings-body'),
    openingsTotal: $('openings-total'),
    addOpening: $('add-opening'),
    geoGross: $('geo-gross'),
    geoOpenings: $('geo-openings'),
    geoNet: $('geo-net'),
    templateSelect: $('template-select'),
    addLayer: $('add-layer'),
    layersBody: $('layers-body'),
    layersTable: $('layers-table'),
    sumThickness: $('sum-thickness'),
    sumPerM2: $('sum-per-m2'),
    sumTotal: $('sum-total'),
    materialsBody: $('materials-body'),
    materialSearch: $('material-search'),
    priceDate: $('price-date'),
    addMaterial: $('add-material'),
    summaryPriceM2: $('sum-price-m2'),
    summaryTotal: $('sum-price-total'),
    summaryGross: $('sum-gross'),
    summaryOpenings: $('sum-openings'),
    summaryNet: $('sum-net'),
    summaryThickness: $('sum-thickness-side'),
    summaryMaterials: $('sum-materials-m2'),
    summaryMarkup: $('sum-markup'),
    summaryProfit: $('sum-profit'),
    breakdown: $('breakdown-bars'),
    issues: $('issues'),
    autosave: $('autosave-status'),
    exportCsv: $('export-csv'),
    print: $('print'),
    reset: $('reset'),
    printMeta: $('print-meta'),
    mobileTotal: $('mobile-total'),
    mobilePrice: $('mobile-price')
  };

  /* ---------- Форматирование ---------- */

  function money(value) {
    return nf0.format(Math.round(Calc.num(value))) + ' ₽';
  }

  function money2(value) {
    return nf2.format(Calc.num(value));
  }

  function pricePerM2(value) {
    return nf2.format(Calc.num(value)) + ' ₽/м²';
  }

  function area(value) {
    return nfArea.format(Calc.num(value)) + ' м²';
  }

  function millimetres(value) {
    const number = Calc.num(value);
    if (!(number > 0)) return '—';
    return (Math.abs(number - Math.round(number)) < 0.001 ? nf0.format(number) : nf1.format(number)) + ' мм';
  }

  function quantity(value, unit) {
    return nfQty.format(Calc.num(value)) + ' ' + unit;
  }

  function percent(value) {
    const number = Calc.num(value);
    return (Math.abs(number - Math.round(number)) < 0.001 ? nf0.format(number) : nf1.format(number)) + ' %';
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function attrSelector(name, value) {
    const safe = window.CSS && CSS.escape ? CSS.escape(String(value)) : String(value);
    return '[' + name + '="' + safe + '"]';
  }

  function uidSelector(id) {
    return attrSelector('data-uid', id);
  }

  /* ---------- Сохранение ---------- */

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      if (!parsed.object || !Array.isArray(parsed.layers) || !Array.isArray(parsed.materials)) return null;
      parsed.openings = Array.isArray(parsed.openings) ? parsed.openings : [];
      parsed.layers = parsed.layers.filter(function (layer) { return layer && typeof layer === 'object'; });
      parsed.materials = parsed.materials.filter(function (material) {
        return material && typeof material === 'object' && material.id;
      });
      parsed.layers.forEach(function (layer) {
        if (!layer.uid) layer.uid = Calc.makeId('layer');
        if (layer.priceOverride === undefined) layer.priceOverride = null;
      });
      parsed.openings.forEach(function (opening) {
        if (!opening.uid) opening.uid = Calc.makeId('opening');
      });
      if (!parsed.materials.length) parsed.materials = Calc.clone(Calc.MATERIALS);
      parsed.priceDate = parsed.priceDate || new Date().toISOString().slice(0, 10);
      parsed.templateId = typeof parsed.templateId === 'string' ? parsed.templateId : '';
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      saveAvailable = true;
      setStatus('Сохранено в ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
    } catch (error) {
      saveAvailable = false;
      setStatus('Автосохранение недоступно — скачайте смету в CSV');
    }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 450);
  }

  function setStatus(text) {
    if (dom.autosave) dom.autosave.textContent = text;
  }

  function markCustomTemplate() {
    state.templateId = '';
    if (dom.templateSelect) dom.templateSelect.value = '';
  }

  /* ---------- Справочник и шаблоны ---------- */

  function findMaterial(id) {
    return state.materials.find(function (material) { return material.id === id; }) || null;
  }

  function findLayer(uid) {
    return state.layers.find(function (layer) { return layer.uid === uid; }) || null;
  }

  function findOpening(uid) {
    return state.openings.find(function (opening) { return opening.uid === uid; }) || null;
  }

  function materialOptionsHtml(selectedId) {
    let html = '<option value="">— выберите материал —</option>';
    const groups = [];
    state.materials.forEach(function (material) {
      const group = material.group || 'Прочие материалы';
      if (groups.indexOf(group) === -1) groups.push(group);
    });
    groups.forEach(function (group) {
      html += '<optgroup label="' + escapeHtml(group) + '">';
      state.materials.forEach(function (material) {
        if ((material.group || 'Прочие материалы') !== group) return;
        html += '<option value="' + escapeHtml(material.id) + '"' +
          (material.id === selectedId ? ' selected' : '') + '>' + escapeHtml(material.name) + '</option>';
      });
      html += '</optgroup>';
    });
    return html;
  }

  function renderTemplateOptions() {
    if (!dom.templateSelect) return;
    let html = '<option value="">Свой набор слоёв</option>';
    Calc.TEMPLATES.forEach(function (template) {
      html += '<option value="' + escapeHtml(template.id) + '">' + escapeHtml(template.name) + '</option>';
    });
    dom.templateSelect.innerHTML = html;
    const template = Calc.templateById(state.templateId);
    dom.templateSelect.value = template ? template.id : '';
  }

  function refreshMaterialSelects() {
    Array.prototype.forEach.call(dom.layersBody.querySelectorAll('.cell-select'), function (select) {
      const row = select.closest('tr[data-uid]');
      const layer = row ? findLayer(row.dataset.uid) : null;
      select.innerHTML = materialOptionsHtml(layer ? layer.materialId : '');
    });
  }

  /* ---------- Объект ---------- */

  function syncObjectInputs() {
    dom.objectInputs.forEach(function (input) {
      const field = input.dataset.object;
      if (field in state.object && input.value !== String(state.object[field])) {
        input.value = state.object[field];
      }
    });
    if (dom.priceDate) dom.priceDate.value = state.priceDate || '';
  }

  function onObjectInput(event) {
    const input = event.target.closest('[data-object]');
    if (!input) return;
    state.object[input.dataset.object] = input.value;
    recalc();
  }

  /* ---------- Проёмы ---------- */

  function createOpeningRow(opening, index) {
    const tr = document.createElement('tr');
    tr.dataset.uid = opening.uid;

    const titleCell = document.createElement('td');
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'cell-input';
    titleInput.dataset.field = 'title';
    titleInput.value = opening.title || '';
    titleInput.placeholder = 'Например, витрина';
    titleInput.setAttribute('aria-label', 'Название проёма ' + (index + 1));
    titleCell.append(titleInput);
    tr.append(titleCell);

    const widthCell = document.createElement('td');
    widthCell.append(numberInput('width', opening.width, 'Ширина проёма ' + (index + 1) + ', м', { min: 0, step: '0.05' }));
    tr.append(widthCell);

    const heightCell = document.createElement('td');
    heightCell.append(numberInput('height', opening.height, 'Высота проёма ' + (index + 1) + ', м', { min: 0, step: '0.05' }));
    tr.append(heightCell);

    const qtyCell = document.createElement('td');
    qtyCell.append(numberInput('qty', opening.qty, 'Количество проёмов ' + (index + 1), { min: 0, step: '1' }));
    tr.append(qtyCell);

    const areaCell = document.createElement('td');
    areaCell.dataset.calc = 'area';
    areaCell.textContent = '—';
    tr.append(areaCell);

    const actionCell = document.createElement('td');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn';
    remove.dataset.action = 'remove-opening';
    remove.textContent = '✕';
    remove.title = 'Удалить проём';
    remove.setAttribute('aria-label', 'Удалить проём ' + (index + 1));
    actionCell.append(remove);
    tr.append(actionCell);

    return tr;
  }

  function renderOpenings() {
    const fragment = document.createDocumentFragment();
    state.openings.forEach(function (opening, index) {
      fragment.append(createOpeningRow(opening, index));
    });
    dom.openingsBody.textContent = '';
    dom.openingsBody.append(fragment);
  }

  function onOpeningsInput(event) {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const row = input.closest('tr[data-uid]');
    if (!row) return;
    const opening = findOpening(row.dataset.uid);
    if (!opening) return;
    opening[input.dataset.field] = input.value;
    recalc();
  }

  function onOpeningsClick(event) {
    const button = event.target.closest('[data-action="remove-opening"]');
    if (!button) return;
    const row = button.closest('tr[data-uid]');
    if (!row) return;
    state.openings = state.openings.filter(function (opening) { return opening.uid !== row.dataset.uid; });
    renderOpenings();
    recalc();
  }

  function addOpening() {
    state.openings.push({
      uid: Calc.makeId('opening'),
      title: 'Проём',
      width: 1,
      height: 1,
      qty: 1
    });
    renderOpenings();
    recalc();
    const lastRow = dom.openingsBody.lastElementChild;
    if (lastRow) {
      const field = lastRow.querySelector('[data-field="width"]');
      if (field) field.focus();
    }
  }

  /* ---------- Слои ---------- */

  function numberInput(field, value, label, options) {
    const settings = options || {};
    const input = document.createElement('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.className = 'cell-input cell-input--num';
    input.dataset.field = field;
    input.setAttribute('aria-label', label);
    input.min = settings.min === undefined ? '0' : String(settings.min);
    if (settings.max !== undefined) input.max = String(settings.max);
    input.step = settings.step || 'any';
    input.value = value === null || value === undefined ? '' : String(value);
    return input;
  }

  function createLayerRow(layer, index) {
    const tr = document.createElement('tr');
    tr.className = 'layer-row';
    tr.dataset.uid = layer.uid;

    const numberCell = document.createElement('td');
    numberCell.className = 'col-index';
    const badge = document.createElement('span');
    badge.className = 'row-num';
    badge.textContent = String(index + 1);
    numberCell.append(badge);
    tr.append(numberCell);

    const materialCell = document.createElement('td');
    materialCell.className = 'col-material';
    const select = document.createElement('select');
    select.className = 'cell-select';
    select.dataset.field = 'materialId';
    select.setAttribute('aria-label', 'Материал слоя ' + (index + 1));
    select.innerHTML = materialOptionsHtml(layer.materialId);
    materialCell.append(select);
    tr.append(materialCell);

    const thicknessCell = document.createElement('td');
    thicknessCell.append(numberInput('thickness', layer.thickness, 'Толщина слоя ' + (index + 1) + ', мм', { min: 0, max: 500, step: '0.01' }));
    tr.append(thicknessCell);

    const unitCell = document.createElement('td');
    const unitBadge = document.createElement('span');
    unitBadge.className = 'unit-cell';
    unitBadge.dataset.unit = '';
    const material = findMaterial(layer.materialId);
    unitBadge.textContent = material ? material.unit : 'м²';
    unitCell.append(unitBadge);
    tr.append(unitCell);

    const consumptionCell = document.createElement('td');
    consumptionCell.append(numberInput('consumption', layer.consumption, 'Расход на м², слой ' + (index + 1), { min: 0, max: 100, step: '0.01' }));
    tr.append(consumptionCell);

    const priceCell = document.createElement('td');
    const priceWrap = document.createElement('div');
    priceWrap.className = 'price-wrap';
    const directoryPrice = material ? material.price : '';
    const rawPrice = layer.priceOverride === null || layer.priceOverride === undefined || layer.priceOverride === ''
      ? directoryPrice
      : layer.priceOverride;
    const priceInput = numberInput('price', rawPrice, 'Цена за единицу, слой ' + (index + 1), { min: 0, max: 1000000, step: '0.01' });
    const resetPrice = document.createElement('button');
    resetPrice.type = 'button';
    resetPrice.className = 'reset-price';
    resetPrice.dataset.action = 'reset-price';
    resetPrice.textContent = '↺';
    resetPrice.title = 'Вернуть цену из справочника';
    resetPrice.setAttribute('aria-label', 'Вернуть цену из справочника, слой ' + (index + 1));
    resetPrice.hidden = true;
    priceWrap.append(priceInput, resetPrice);
    priceCell.append(priceWrap);
    tr.append(priceCell);

    ['costM2', 'quantity', 'total'].forEach(function (key) {
      const cell = document.createElement('td');
      cell.className = 'calc-cell';
      cell.dataset.calc = key;
      cell.textContent = '—';
      cell.title = 'Расчётная ячейка: изменяется автоматически';
      tr.append(cell);
    });

    const removeCell = document.createElement('td');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn';
    remove.dataset.action = 'remove-layer';
    remove.textContent = '✕';
    remove.title = 'Удалить слой';
    remove.setAttribute('aria-label', 'Удалить слой ' + (index + 1));
    removeCell.append(remove);
    tr.append(removeCell);

    return tr;
  }

  function renderLayers() {
    const fragment = document.createDocumentFragment();
    state.layers.forEach(function (layer, index) {
      fragment.append(createLayerRow(layer, index));
    });
    dom.layersBody.textContent = '';
    dom.layersBody.append(fragment);
  }

  function refreshUnits() {
    Array.prototype.forEach.call(dom.layersBody.querySelectorAll('tr[data-uid]'), function (tr) {
      const layer = findLayer(tr.dataset.uid);
      const material = layer ? findMaterial(layer.materialId) : null;
      const unit = tr.querySelector('[data-unit]');
      if (unit) unit.textContent = material ? material.unit : 'м²';
    });
  }

  function onLayerInput(event) {
    const input = event.target.closest('input[data-field]');
    if (!input) return;
    const row = input.closest('tr[data-uid]');
    if (!row) return;
    const layer = findLayer(row.dataset.uid);
    if (!layer) return;
    const field = input.dataset.field;
    if (field === 'price') {
      layer.priceOverride = input.value === '' ? null : input.value;
    } else if (field === 'thickness' || field === 'consumption') {
      layer[field] = input.value;
    } else {
      return;
    }
    markCustomTemplate();
    recalc();
  }

  function onLayerChange(event) {
    const select = event.target.closest('select[data-field="materialId"]');
    if (!select) return;
    const row = select.closest('tr[data-uid]');
    if (!row) return;
    const layer = findLayer(row.dataset.uid);
    if (!layer) return;
    layer.materialId = select.value;
    layer.priceOverride = null;

    const material = findMaterial(layer.materialId);
    layer.thickness = material ? material.thickness : 0;

    const thicknessInput = row.querySelector('[data-field="thickness"]');
    if (thicknessInput) thicknessInput.value = String(layer.thickness);
    const priceInput = row.querySelector('[data-field="price"]');
    if (priceInput) priceInput.value = material ? String(material.price) : '';

    markCustomTemplate();
    recalc();
  }

  function onLayerFieldChange(event) {
    const priceInput = event.target.closest('input[data-field="price"]');
    if (!priceInput) return;
    const row = priceInput.closest('tr[data-uid]');
    const layer = row ? findLayer(row.dataset.uid) : null;
    if (!layer) return;
    if (priceInput.value !== '') return;
    // Пустая цена — возвращаем значение из справочника.
    layer.priceOverride = null;
    const material = findMaterial(layer.materialId);
    priceInput.value = material ? String(material.price) : '';
    recalc();
  }

  function onLayerClick(event) {
    const reset = event.target.closest('[data-action="reset-price"]');
    if (reset) {
      const row = reset.closest('tr[data-uid]');
      const layer = row ? findLayer(row.dataset.uid) : null;
      if (!layer) return;
      layer.priceOverride = null;
      const material = findMaterial(layer.materialId);
      const priceInput = row.querySelector('[data-field="price"]');
      if (priceInput) priceInput.value = material ? String(material.price) : '';
      markCustomTemplate();
      recalc();
      return;
    }

    const remove = event.target.closest('[data-action="remove-layer"]');
    if (!remove) return;
    const row = remove.closest('tr[data-uid]');
    if (!row) return;
    state.layers = state.layers.filter(function (layer) { return layer.uid !== row.dataset.uid; });
    markCustomTemplate();
    renderLayers();
    recalc();
  }

  function addLayer() {
    state.layers.push({
      uid: Calc.makeId('layer'),
      materialId: '',
      thickness: 0,
      consumption: 1,
      priceOverride: null
    });
    markCustomTemplate();
    renderLayers();
    recalc();
    const lastRow = dom.layersBody.lastElementChild;
    if (lastRow) {
      const select = lastRow.querySelector('select[data-field="materialId"]');
      if (select) select.focus();
    }
  }

  function applyTemplate(templateId) {
    const template = Calc.templateById(templateId);
    if (!template) return;
    state.templateId = template.id;
    state.layers = Calc.createLayersFromTemplate(template.id);
    renderLayers();
    recalc();
    setStatus('Применён шаблон «' + template.name + '»');
  }

  /* ---------- Справочник ---------- */

  function createMaterialRow(material, usageCount) {
    const tr = document.createElement('tr');
    tr.dataset.mid = material.id;
    if (usageCount > 0) tr.classList.add('is-used');

    const nameCell = document.createElement('td');
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'cell-input cell-input--name';
    nameInput.dataset.field = 'name';
    nameInput.value = material.name || '';
    nameInput.maxLength = 120;
    nameInput.setAttribute('aria-label', 'Наименование материала');
    nameCell.append(nameInput);
    tr.append(nameCell);

    const unitCell = document.createElement('td');
    const unitSelect = document.createElement('select');
    unitSelect.className = 'cell-select';
    unitSelect.dataset.field = 'unit';
    unitSelect.setAttribute('aria-label', 'Единица измерения: ' + (material.name || 'материал'));
    unitSelect.innerHTML = Calc.UNITS.map(function (unit) {
      return '<option value="' + escapeHtml(unit) + '"' + (unit === material.unit ? ' selected' : '') + '>' + escapeHtml(unit) + '</option>';
    }).join('');
    unitCell.append(unitSelect);
    tr.append(unitCell);

    const priceCell = document.createElement('td');
    const priceInput = numberInput('price', material.price, 'Закупочная цена: ' + (material.name || 'материал'), { min: 0, max: 1000000, step: '0.01' });
    priceCell.append(priceInput);
    tr.append(priceCell);

    const thicknessCell = document.createElement('td');
    thicknessCell.append(numberInput('thickness', material.thickness, 'Толщина по умолчанию: ' + (material.name || 'материал'), { min: 0, max: 500, step: '0.01' }));
    tr.append(thicknessCell);

    const usageCell = document.createElement('td');
    const usage = document.createElement('span');
    usage.className = 'usage-count';
    usage.dataset.usage = '';
    usage.textContent = String(usageCount);
    usage.title = 'Сколько слоёв используют материал';
    usageCell.append(usage);
    tr.append(usageCell);

    const actionCell = document.createElement('td');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn';
    remove.dataset.action = 'remove-material';
    remove.textContent = '✕';
    remove.title = 'Удалить материал';
    remove.setAttribute('aria-label', 'Удалить материал: ' + (material.name || 'без названия'));
    actionCell.append(remove);
    tr.append(actionCell);

    return tr;
  }

  function usageCount(materialId) {
    return state.layers.filter(function (layer) { return layer.materialId === materialId; }).length;
  }

  function renderMaterials() {
    const fragment = document.createDocumentFragment();
    state.materials.forEach(function (material) {
      fragment.append(createMaterialRow(material, usageCount(material.id)));
    });
    dom.materialsBody.textContent = '';
    dom.materialsBody.append(fragment);
    applyMaterialFilter();
  }

  function applyMaterialFilter() {
    if (!dom.materialSearch) return;
    const term = dom.materialSearch.value.trim().toLowerCase();
    Array.prototype.forEach.call(dom.materialsBody.children, function (tr) {
      const nameInput = tr.querySelector('[data-field="name"]');
      const name = nameInput ? nameInput.value.toLowerCase() : '';
      tr.classList.toggle('is-hidden', Boolean(term) && name.indexOf(term) === -1);
    });
  }

  function updateUsageCounts() {
    Array.prototype.forEach.call(dom.materialsBody.children, function (tr) {
      const count = usageCount(tr.dataset.mid);
      const badge = tr.querySelector('[data-usage]');
      if (badge) badge.textContent = String(count);
      tr.classList.toggle('is-used', count > 0);
    });
  }

  function updateOptionName(materialId, name) {
    Array.prototype.forEach.call(dom.layersBody.querySelectorAll('.cell-select option'), function (option) {
      if (option.value === materialId) option.textContent = name;
    });
  }

  function updateRowUnits(materialId, unit) {
    Array.prototype.forEach.call(dom.layersBody.querySelectorAll('tr[data-uid]'), function (tr) {
      const layer = findLayer(tr.dataset.uid);
      if (!layer || layer.materialId !== materialId) return;
      const unitBadge = tr.querySelector('[data-unit]');
      if (unitBadge) unitBadge.textContent = unit;
    });
  }

  function onMaterialInput(event) {
    const input = event.target.closest('input[data-field]');
    if (!input) return;
    const row = input.closest('tr[data-mid]');
    if (!row) return;
    const material = findMaterial(row.dataset.mid);
    if (!material) return;
    const field = input.dataset.field;

    if (field === 'name') {
      material.name = input.value;
      updateOptionName(material.id, material.name || 'Без названия');
      applyMaterialFilter();
      recalc();
      return;
    }

    if (field === 'price') {
      material.price = input.value;
      syncLinkedPriceInputs(material);
      recalc();
      return;
    }

    if (field === 'thickness') {
      material.thickness = input.value;
      scheduleSave();
    }
  }

  function onMaterialChange(event) {
    const select = event.target.closest('select[data-field="unit"]');
    if (!select) return;
    const row = select.closest('tr[data-mid]');
    if (!row) return;
    const material = findMaterial(row.dataset.mid);
    if (!material) return;
    material.unit = select.value;
    updateRowUnits(material.id, material.unit);
    recalc();
  }

  function syncLinkedPriceInputs(material) {
    Array.prototype.forEach.call(dom.layersBody.querySelectorAll('tr[data-uid]'), function (tr) {
      const layer = findLayer(tr.dataset.uid);
      if (!layer || layer.materialId !== material.id) return;
      if (layer.priceOverride !== null && layer.priceOverride !== undefined && layer.priceOverride !== '') return;
      const input = tr.querySelector('[data-field="price"]');
      if (input && document.activeElement !== input) input.value = String(material.price);
    });
  }

  function onMaterialClick(event) {
    const button = event.target.closest('[data-action="remove-material"]');
    if (!button) return;
    const row = button.closest('tr[data-mid]');
    if (!row) return;
    const material = findMaterial(row.dataset.mid);
    if (!material) return;
    const used = usageCount(material.id);
    if (used > 0) {
      window.alert('Материал «' + material.name + '» используется в ' + used + ' слое(ях). Сначала замените его в таблице слоёв.');
      return;
    }
    if (!window.confirm('Удалить материал «' + material.name + '» из справочника?')) return;
    state.materials = state.materials.filter(function (item) { return item.id !== material.id; });
    renderMaterials();
    refreshMaterialSelects();
    recalc();
  }

  function addMaterial() {
    const material = {
      id: Calc.makeId('material'),
      name: 'Новый материал',
      unit: 'м²',
      price: 0,
      thickness: 0,
      group: 'Прочие материалы'
    };
    state.materials.push(material);
    dom.materialSearch.value = '';
    renderMaterials();
    refreshMaterialSelects();
    recalc();
    const row = dom.materialsBody.querySelector(attrSelector('data-mid', material.id));
    const nameInput = row ? row.querySelector('[data-field="name"]') : null;
    if (nameInput) {
      nameInput.focus();
      nameInput.select();
    }
  }

  /* ---------- Пересчёт и вывод ---------- */

  function recalc() {
    const estimate = Calc.computeEstimate(state);
    const validation = Calc.validate(state);

    // Строки слоёв
    Array.prototype.forEach.call(dom.layersBody.querySelectorAll('tr[data-uid]'), function (tr) {
      const layer = estimate.layers.find(function (item) { return item.uid === tr.dataset.uid; });
      if (!layer) return;
      const costCell = tr.querySelector('[data-calc="costM2"]');
      const quantityCell = tr.querySelector('[data-calc="quantity"]');
      const totalCell = tr.querySelector('[data-calc="total"]');
      if (costCell) costCell.textContent = money2(layer.costPerM2);
      if (quantityCell) quantityCell.textContent = quantity(layer.quantity, layer.unit);
      if (totalCell) totalCell.textContent = money(layer.total);
      const resetButton = tr.querySelector('[data-action="reset-price"]');
      if (resetButton) resetButton.hidden = !layer.hasOverride;
      const unitBadge = tr.querySelector('[data-unit]');
      if (unitBadge) unitBadge.textContent = layer.unit;
    });

    // Строки проёмов
    Array.prototype.forEach.call(dom.openingsBody.querySelectorAll('tr[data-uid]'), function (tr) {
      const opening = estimate.geometry.openings.find(function (item) { return item.uid === tr.dataset.uid; });
      const cell = tr.querySelector('[data-calc="area"]');
      if (cell) cell.textContent = opening ? area(opening.area) : '0 м²';
    });

    const geometry = estimate.geometry;
    dom.geoGross.textContent = area(geometry.gross);
    dom.geoOpenings.textContent = area(geometry.openingsArea);
    dom.geoNet.textContent = area(geometry.net);
    dom.openingsTotal.textContent = area(geometry.openingsArea);

    dom.sumThickness.textContent = millimetres(estimate.thickness);
    dom.sumPerM2.textContent = money2(estimate.materialCostPerM2);
    dom.sumTotal.textContent = money(estimate.materialCostTotal);

    dom.summaryPriceM2.textContent = pricePerM2(estimate.pricePerM2);
    dom.summaryTotal.textContent = money(estimate.totalPrice);
    dom.summaryGross.textContent = area(geometry.gross);
    dom.summaryOpenings.textContent = area(geometry.openingsArea);
    dom.summaryNet.textContent = area(geometry.net);
    dom.summaryThickness.textContent = millimetres(estimate.thickness);
    dom.summaryMaterials.textContent = pricePerM2(estimate.materialCostPerM2);
    dom.summaryMarkup.textContent = percent(estimate.markup);
    dom.summaryProfit.textContent = money(estimate.profitTotal);
    dom.mobileTotal.textContent = money(estimate.totalPrice);
    dom.mobilePrice.textContent = nf0.format(Math.round(estimate.pricePerM2)) + ' ₽/м²';

    renderBreakdown(estimate);
    renderIssues(validation.issues, estimate);
    updateUsageCounts();
    updatePrintMeta(estimate);

    scheduleSave();
  }

  function renderBreakdown(estimate) {
    const wrap = dom.breakdown;
    wrap.textContent = '';
    const layers = estimate.layers
      .filter(function (layer) { return layer.costPerM2 > 0; })
      .slice()
      .sort(function (a, b) { return b.costPerM2 - a.costPerM2; });

    if (!layers.length) {
      const empty = document.createElement('p');
      empty.className = 'bar-empty';
      empty.textContent = 'Добавьте слои — появится структура затрат.';
      wrap.append(empty);
      return;
    }

    const total = estimate.materialCostPerM2 || 1;
    const top = layers.slice(0, 4);
    const rest = layers.slice(4).reduce(function (acc, layer) { return acc + layer.costPerM2; }, 0);
    const rows = top.map(function (layer) { return { name: layer.name, value: layer.costPerM2 }; });
    if (rest > 0) rows.push({ name: 'Прочие слои', value: rest });

    rows.forEach(function (row) {
      const share = row.value / total * 100;
      const rowEl = document.createElement('div');
      rowEl.className = 'bar-row';

      const name = document.createElement('span');
      name.className = 'bar-name';
      name.textContent = row.name;
      name.title = row.name;

      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = Math.round(share) + ' %';

      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = Math.max(2, Math.min(100, share)) + '%';
      track.append(fill);

      rowEl.append(name, value, track);
      wrap.append(rowEl);
    });
  }

  const OBJECT_FIELDS = {
    OBJ_LENGTH: 'length',
    OBJ_HEIGHT: 'height',
    OBJ_WALLS: 'walls',
    OBJ_MARKUP: 'markup'
  };

  function clearIssueMarks() {
    Array.prototype.forEach.call(document.querySelectorAll('.input.is-invalid, .cell-input.is-invalid, .cell-select.is-invalid'), function (input) {
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.field-error'), function (error) {
      error.hidden = true;
      error.textContent = '';
    });
    Array.prototype.forEach.call(document.querySelectorAll('tr.is-row-invalid'), function (row) {
      row.classList.remove('is-row-invalid');
    });
  }

  function renderIssues(issues, estimate) {
    clearIssueMarks();
    dom.issues.textContent = '';

    issues.forEach(function (issue) {
      if (issue.code in OBJECT_FIELDS) {
        const field = OBJECT_FIELDS[issue.code];
        const input = document.querySelector('[data-object="' + field + '"]');
        const error = $('err-' + field);
        if (input) {
          input.classList.add('is-invalid');
          input.setAttribute('aria-invalid', 'true');
        }
        if (error) {
          error.textContent = issue.message;
          error.hidden = false;
        }
        return;
      }

      const target = issue.ref ? document.querySelector(uidSelector(issue.ref)) : null;
      if (target) {
        target.classList.add('is-row-invalid');
        const fieldMap = { LAYER_NO_MATERIAL: 'materialId', LAYER_NO_QTY: 'consumption', LAYER_NO_PRICE: 'price' };
        const field = fieldMap[issue.code];
        if (field) {
          const control = target.querySelector('[data-field="' + field + '"]');
          if (control) {
            control.classList.add('is-invalid');
            control.setAttribute('aria-invalid', 'true');
          }
        }
      }
    });

    const shown = issues.slice(0, 6);
    shown.forEach(function (issue) {
      const item = document.createElement('p');
      item.className = 'issue' + (issue.level === 'error' ? ' issue--error' : '');
      item.textContent = (issue.level === 'error' ? 'Ошибка: ' : 'Проверьте: ') + issue.message;
      dom.issues.append(item);
    });
    if (issues.length > shown.length) {
      const more = document.createElement('p');
      more.className = 'issue';
      more.textContent = 'И ещё замечаний: ' + (issues.length - shown.length) + '.';
      dom.issues.append(more);
    }

    if (!issues.length) {
      const ok = document.createElement('p');
      ok.className = 'issue issue--ok';
      ok.textContent = 'Проверка пройдена: данные корректны, расчёт готов к выгрузке.';
      dom.issues.append(ok);
    }

    // Пустой справочник не должен приводить к «пустому» итогу без пояснения.
    if (estimate.layers.length && estimate.materialCostPerM2 === 0) {
      const note = document.createElement('p');
      note.className = 'issue';
      note.textContent = 'Стоимость материалов равна нулю — проверьте цены и расход в слоях.';
      dom.issues.append(note);
    }
  }

  function updatePrintMeta(estimate) {
    if (!dom.printMeta) return;
    const today = new Date().toLocaleDateString('ru-RU');
    const parsedDate = state.priceDate ? new Date(state.priceDate + 'T00:00:00') : null;
    const priceDate = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.toLocaleDateString('ru-RU') : 'не указан';
    dom.printMeta.textContent = 'Сформировано: ' + today + ' · Прайс-лист от: ' + priceDate +
      ' · Площадь нетто: ' + area(estimate.geometry.net) +
      ' · Цена: ' + pricePerM2(estimate.pricePerM2) +
      ' · Итого: ' + money(estimate.totalPrice);
  }

  /* ---------- Действия ---------- */

  function exportCsv() {
    const estimate = Calc.computeEstimate(state);
    const csv = Calc.buildCsv(state, estimate, { date: new Date().toLocaleDateString('ru-RU') });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pirog-steny_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
    setStatus('Смета выгружена в CSV');
  }

  function resetAll() {
    if (!window.confirm('Сбросить расчёт и справочник к исходным значениям? Текущие изменения будут потеряны.')) return;
    state = Calc.createDefaultState();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) { /* приватный режим — просто продолжаем */ }
    dom.materialSearch.value = '';
    renderTemplateOptions();
    renderOpenings();
    renderLayers();
    renderMaterials();
    syncObjectInputs();
    recalc();
    setStatus('Сброшено к исходным значениям');
  }

  /* ---------- Инициализация ---------- */

  function bindEvents() {
    dom.objectInputs.forEach(function (input) {
      input.addEventListener('input', onObjectInput);
    });

    dom.openingsBody.addEventListener('input', onOpeningsInput);
    dom.openingsBody.addEventListener('click', onOpeningsClick);
    dom.addOpening.addEventListener('click', addOpening);

    dom.layersBody.addEventListener('input', onLayerInput);
    dom.layersBody.addEventListener('change', onLayerChange);
    dom.layersBody.addEventListener('change', onLayerFieldChange);
    dom.layersBody.addEventListener('click', onLayerClick);
    dom.addLayer.addEventListener('click', addLayer);

    if (dom.templateSelect) {
      dom.templateSelect.addEventListener('change', function () {
        if (dom.templateSelect.value) applyTemplate(dom.templateSelect.value);
      });
    }

    dom.materialsBody.addEventListener('input', onMaterialInput);
    dom.materialsBody.addEventListener('change', onMaterialChange);
    dom.materialsBody.addEventListener('click', onMaterialClick);
    dom.addMaterial.addEventListener('click', addMaterial);
    dom.materialSearch.addEventListener('input', applyMaterialFilter);
    dom.priceDate.addEventListener('change', function () {
      state.priceDate = dom.priceDate.value;
      recalc();
    });

    dom.exportCsv.addEventListener('click', exportCsv);
    dom.print.addEventListener('click', function () { window.print(); });
    dom.reset.addEventListener('click', resetAll);
  }

  function init() {
    const docs = document.getElementById('calc-docs');
    if (docs && window.location.hash === '#calc-docs') docs.open = true;
    dom.materialSearch.value = '';
    renderTemplateOptions();
    renderOpenings();
    renderLayers();
    renderMaterials();
    syncObjectInputs();
    bindEvents();
    recalc();

    if (!saveAvailable) {
      setStatus('Автосохранение недоступно в этом браузере');
    }
  }

  init();
})();
