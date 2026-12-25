/*
 * Калькулятор пирога стены модульного здания на металлокаркасе.
 * Расчётное ядро: чистые функции без DOM — используется интерфейсом
 * calculator.js и покрывается тестами tests/wall-calc-engine.test.js.
 *
 * Формулы:
 *   S брутто        = L × H × N стен
 *   S проёмов       = Σ (ширина × высота × количество)
 *   S нетто         = S брутто − S проёмов
 *   Слой, ₽/м²      = расход на м² × цена за единицу
 *   Слой, ₽/объект  = Слой, ₽/м² × S нетто
 *   Материалы, ₽/м² = Σ Слой, ₽/м²
 *   Цена, ₽/м²      = Материалы, ₽/м² × (1 + наценка / 100)
 *   Итого, ₽        = Цена, ₽/м² × S нетто
 *
 * Работает без макросов и без сервера: все данные остаются в браузере.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WallCalc = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.0.0';
  const UNITS = ['м²', 'м.п.', 'шт.', 'компл.', 'кг'];

  const MATERIALS = [
    // Наружная обшивка
    { id: 'prof-c8', name: 'Профлист С8 оцинкованный 0,45 мм', unit: 'м²', price: 720, thickness: 0.45, group: 'Наружная обшивка' },
    { id: 'prof-c8-paint', name: 'Профлист С8 окрашенный 0,5 мм', unit: 'м²', price: 890, thickness: 0.5, group: 'Наружная обшивка' },
    { id: 'metal-siding', name: 'Металлосайдинг 0,5 мм', unit: 'м²', price: 980, thickness: 0.5, group: 'Наружная обшивка' },
    // Изоляция
    { id: 'membrane', name: 'Ветрогидрозащитная мембрана', unit: 'м²', price: 95, thickness: 0.2, group: 'Изоляция' },
    { id: 'vapor-barrier', name: 'Пароизоляционная плёнка', unit: 'м²', price: 75, thickness: 0.15, group: 'Изоляция' },
    { id: 'wool-100', name: 'Минеральная вата 100 мм', unit: 'м²', price: 780, thickness: 100, group: 'Изоляция' },
    { id: 'wool-150', name: 'Минеральная вата 150 мм', unit: 'м²', price: 1150, thickness: 150, group: 'Изоляция' },
    { id: 'wool-200', name: 'Минеральная вата 200 мм', unit: 'м²', price: 1520, thickness: 200, group: 'Изоляция' },
    { id: 'xps-50', name: 'Пенополистирол XPS 50 мм', unit: 'м²', price: 520, thickness: 50, group: 'Изоляция' },
    // Каркас и обрешётка
    { id: 'batten-25', name: 'Обрешётка, брус 25×50 мм', unit: 'м.п.', price: 70, thickness: 25, group: 'Каркас и обрешётка' },
    { id: 'batten-20', name: 'Контррейка, брус 20×40 мм', unit: 'м.п.', price: 45, thickness: 20, group: 'Каркас и обрешётка' },
    { id: 'stud-100', name: 'Стойка С-профиль 100×50×2 мм', unit: 'м.п.', price: 380, thickness: 0, group: 'Каркас и обрешётка' },
    { id: 'stud-150', name: 'Стойка С-профиль 150×50×2 мм', unit: 'м.п.', price: 460, thickness: 0, group: 'Каркас и обрешётка' },
    { id: 'stud-200', name: 'Стойка С-профиль 200×50×2 мм', unit: 'м.п.', price: 540, thickness: 0, group: 'Каркас и обрешётка' },
    { id: 'frame-pipe', name: 'Обвязочная труба 100×50×3 мм', unit: 'м.п.', price: 720, thickness: 0, group: 'Каркас и обрешётка' },
    // Внутренняя обшивка
    { id: 'osb-9', name: 'ОСП-3 9 мм', unit: 'м²', price: 520, thickness: 9, group: 'Внутренняя обшивка' },
    { id: 'gkl-125', name: 'ГКЛ 12,5 мм', unit: 'м²', price: 380, thickness: 12.5, group: 'Внутренняя обшивка' },
    { id: 'csp-10', name: 'ЦСП 10 мм', unit: 'м²', price: 610, thickness: 10, group: 'Внутренняя обшивка' },
    { id: 'prof-c8-inner', name: 'Профлист С8 (внутренняя обшивка)', unit: 'м²', price: 720, thickness: 0.45, group: 'Внутренняя обшивка' },
    // Крепёж и доборы
    { id: 'fasteners', name: 'Крепёж: саморезы, дюбели (комплект на м²)', unit: 'компл.', price: 140, thickness: 0, group: 'Крепёж и доборы' },
    { id: 'sealant', name: 'Герметик, уплотнительная лента', unit: 'м.п.', price: 90, thickness: 0, group: 'Крепёж и доборы' },
    { id: 'trims', name: 'Нащельники, уголки, доборы', unit: 'м.п.', price: 260, thickness: 0, group: 'Крепёж и доборы' },
    { id: 'primer', name: 'Антисептик / грунт по металлу', unit: 'м²', price: 110, thickness: 0, group: 'Крепёж и доборы' }
  ];

  const TEMPLATES = [
    {
      id: 'warm-150',
      name: 'Тёплый контур 150 мм',
      note: 'Четырёхслойная стена с вентзазором, ОСП и ГКЛ изнутри',
      layers: [
        { materialId: 'prof-c8', thickness: 0.45, consumption: 1.1 },
        { materialId: 'membrane', thickness: 0.2, consumption: 1.15 },
        { materialId: 'batten-25', thickness: 25, consumption: 1.8 },
        { materialId: 'wool-150', thickness: 150, consumption: 1.05 },
        { materialId: 'vapor-barrier', thickness: 0.15, consumption: 1.15 },
        { materialId: 'batten-20', thickness: 20, consumption: 1.7 },
        { materialId: 'stud-150', thickness: 0, consumption: 2 },
        { materialId: 'frame-pipe', thickness: 0, consumption: 0.9 },
        { materialId: 'osb-9', thickness: 9, consumption: 1.1 },
        { materialId: 'gkl-125', thickness: 12.5, consumption: 1.1 },
        { materialId: 'fasteners', thickness: 0, consumption: 1 },
        { materialId: 'sealant', thickness: 0, consumption: 1.2 },
        { materialId: 'trims', thickness: 0, consumption: 0.8 },
        { materialId: 'primer', thickness: 0, consumption: 1 }
      ]
    },
    {
      id: 'warm-200',
      name: 'Тёплый контур 200 мм',
      note: 'Усиленное утепление для северных регионов',
      layers: [
        { materialId: 'prof-c8', thickness: 0.45, consumption: 1.1 },
        { materialId: 'membrane', thickness: 0.2, consumption: 1.15 },
        { materialId: 'batten-25', thickness: 25, consumption: 1.8 },
        { materialId: 'wool-200', thickness: 200, consumption: 1.05 },
        { materialId: 'vapor-barrier', thickness: 0.15, consumption: 1.15 },
        { materialId: 'batten-20', thickness: 20, consumption: 1.7 },
        { materialId: 'stud-200', thickness: 0, consumption: 2 },
        { materialId: 'frame-pipe', thickness: 0, consumption: 0.9 },
        { materialId: 'osb-9', thickness: 9, consumption: 1.1 },
        { materialId: 'gkl-125', thickness: 12.5, consumption: 1.1 },
        { materialId: 'fasteners', thickness: 0, consumption: 1 },
        { materialId: 'sealant', thickness: 0, consumption: 1.2 },
        { materialId: 'trims', thickness: 0, consumption: 0.8 }
      ]
    },
    {
      id: 'cold-100',
      name: 'Холодный склад 100 мм',
      note: 'Профлист с двух сторон, утепление 100 мм',
      layers: [
        { materialId: 'prof-c8', thickness: 0.45, consumption: 1.1 },
        { materialId: 'membrane', thickness: 0.2, consumption: 1.15 },
        { materialId: 'wool-100', thickness: 100, consumption: 1.05 },
        { materialId: 'vapor-barrier', thickness: 0.15, consumption: 1.15 },
        { materialId: 'stud-100', thickness: 0, consumption: 2 },
        { materialId: 'frame-pipe', thickness: 0, consumption: 0.9 },
        { materialId: 'prof-c8-inner', thickness: 0.45, consumption: 1.1 },
        { materialId: 'fasteners', thickness: 0, consumption: 1 },
        { materialId: 'sealant', thickness: 0, consumption: 1.2 },
        { materialId: 'trims', thickness: 0, consumption: 0.8 }
      ]
    },
    {
      id: 'partition-100',
      name: 'Внутренняя перегородка 100 мм',
      note: 'ГКЛ с двух сторон, минеральная вата, стойки 100 мм',
      layers: [
        { materialId: 'gkl-125', thickness: 12.5, consumption: 1.1 },
        { materialId: 'wool-100', thickness: 100, consumption: 1.05 },
        { materialId: 'stud-100', thickness: 0, consumption: 2.2 },
        { materialId: 'gkl-125', thickness: 12.5, consumption: 1.1 },
        { materialId: 'fasteners', thickness: 0, consumption: 1 },
        { materialId: 'sealant', thickness: 0, consumption: 1 }
      ]
    }
  ];

  let uidCounter = 0;
  function makeId(prefix) {
    uidCounter += 1;
    return prefix + '-' + Date.now().toString(36) + '-' + uidCounter.toString(36);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function parseNumber(value) {
    if (typeof value === 'number') return isFinite(value) ? value : NaN;
    if (value === null || value === undefined) return NaN;
    const cleaned = String(value).replace(/\s/g, '').replace(',', '.');
    if (cleaned === '') return NaN;
    const parsed = Number(cleaned);
    return isFinite(parsed) ? parsed : NaN;
  }

  function num(value, fallback) {
    const parsed = parseNumber(value);
    return isFinite(parsed) ? parsed : (fallback === undefined ? 0 : fallback);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round(value, digits) {
    const factor = Math.pow(10, digits === undefined ? 2 : digits);
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }

  function sum(values) {
    return values.reduce(function (acc, item) { return acc + (isFinite(item) ? item : 0); }, 0);
  }

  function templateById(id) {
    return TEMPLATES.find(function (template) { return template.id === id; }) || null;
  }

  function createLayersFromTemplate(templateId) {
    const template = templateById(templateId) || TEMPLATES[0];
    return template.layers.map(function (layer) {
      return {
        uid: makeId('layer'),
        materialId: layer.materialId,
        thickness: layer.thickness,
        consumption: layer.consumption,
        priceOverride: null
      };
    });
  }

  function createDefaultState() {
    return {
      version: VERSION,
      object: { length: 6, height: 3, walls: 4, markup: 15 },
      openings: [
        { uid: makeId('opening'), title: 'Дверь', width: 0.9, height: 2.1, qty: 1 },
        { uid: makeId('opening'), title: 'Окно', width: 1.2, height: 1.2, qty: 2 }
      ],
      layers: createLayersFromTemplate('warm-150'),
      materials: clone(MATERIALS),
      templateId: 'warm-150',
      priceDate: new Date().toISOString().slice(0, 10)
    };
  }

  function computeOpenings(openings) {
    const items = (Array.isArray(openings) ? openings : []).map(function (opening) {
      const width = Math.max(0, num(opening.width));
      const height = Math.max(0, num(opening.height));
      const qty = Math.max(0, num(opening.qty));
      return {
        uid: opening.uid,
        title: String(opening.title || '').trim(),
        width: width,
        height: height,
        qty: qty,
        area: width * height * qty
      };
    });
    return { items: items, total: round(sum(items.map(function (item) { return item.area; })), 4) };
  }

  function computeGeometry(object) {
    const params = object || {};
    const length = Math.max(0, num(params.length));
    const height = Math.max(0, num(params.height));
    const walls = Math.max(0, num(params.walls));
    const openings = computeOpenings(params.openings);
    const gross = round(length * height * walls, 4);
    const net = round(Math.max(0, gross - openings.total), 4);
    return {
      length: length,
      height: height,
      walls: walls,
      gross: gross,
      openingsArea: openings.total,
      openings: openings.items,
      net: net
    };
  }

  function findMaterial(materials, id) {
    if (!Array.isArray(materials)) return null;
    return materials.find(function (material) { return material.id === id; }) || null;
  }

  function computeLayer(layer, materials, areaNet) {
    const material = findMaterial(materials, layer.materialId);
    const directoryPrice = material ? Math.max(0, num(material.price)) : 0;
    const override = layer.priceOverride === null || layer.priceOverride === undefined || layer.priceOverride === ''
      ? null
      : Math.max(0, num(layer.priceOverride));
    const price = override === null ? directoryPrice : override;
    const consumption = Math.max(0, num(layer.consumption));
    const thickness = Math.max(0, num(layer.thickness));
    const costPerM2 = consumption * price;
    const area = Math.max(0, num(areaNet));
    const hasOverride = override !== null && Math.abs(override - directoryPrice) > 0.0001;

    return {
      uid: layer.uid,
      materialId: layer.materialId || '',
      material: material,
      name: material ? material.name : 'Материал не выбран',
      unit: material ? material.unit : 'м²',
      group: material ? material.group : '',
      thickness: thickness,
      consumption: consumption,
      price: price,
      directoryPrice: directoryPrice,
      hasOverride: hasOverride,
      costPerM2: costPerM2,
      quantity: consumption * area,
      total: costPerM2 * area
    };
  }

  function computeEstimate(state) {
    const source = state || {};
    const geometry = computeGeometry(Object.assign({}, source.object, { openings: source.openings }));
    const layers = (Array.isArray(source.layers) ? source.layers : []).map(function (layer) {
      return computeLayer(layer, source.materials, geometry.net);
    });
    const materialCostPerM2 = sum(layers.map(function (layer) { return layer.costPerM2; }));
    const materialCostTotal = sum(layers.map(function (layer) { return layer.total; }));
    const thickness = sum(layers.map(function (layer) { return layer.thickness; }));
    const markup = clamp(num(source.object && source.object.markup), 0, 500);
    const markupAmountPerM2 = materialCostPerM2 * markup / 100;
    const pricePerM2 = materialCostPerM2 + markupAmountPerM2;
    const totalPrice = pricePerM2 * geometry.net;
    const profitTotal = totalPrice - materialCostTotal;

    return {
      geometry: geometry,
      layers: layers,
      materialCostPerM2: materialCostPerM2,
      materialCostTotal: materialCostTotal,
      thickness: thickness,
      markup: markup,
      markupAmountPerM2: markupAmountPerM2,
      pricePerM2: pricePerM2,
      totalPrice: totalPrice,
      profitTotal: profitTotal
    };
  }

  function isBlank(value) {
    return value === null || value === undefined || String(value).trim() === '';
  }

  function validate(state) {
    const issues = [];
    const object = state.object || {};
    const geometry = computeGeometry(Object.assign({}, object, { openings: state.openings }));
    const layers = Array.isArray(state.layers) ? state.layers : [];

    function add(level, code, message, ref) {
      issues.push({ level: level, code: code, message: message, ref: ref || null });
    }

    if (isBlank(object.length) || num(object.length) <= 0) {
      add('error', 'OBJ_LENGTH', 'Укажите длину стены больше нуля.', 'length');
    }
    if (isBlank(object.height) || num(object.height) <= 0) {
      add('error', 'OBJ_HEIGHT', 'Укажите высоту стены больше нуля.', 'height');
    }
    if (isBlank(object.walls) || num(object.walls) <= 0 || Math.round(num(object.walls)) !== num(object.walls)) {
      add('error', 'OBJ_WALLS', 'Количество стен — целое число больше нуля.', 'walls');
    }
    const markup = num(object.markup);
    if (isBlank(object.markup) || markup < 0 || markup > 500) {
      add('error', 'OBJ_MARKUP', 'Наценка — от 0 до 500 %.', 'markup');
    }

    (Array.isArray(state.openings) ? state.openings : []).forEach(function (opening, index) {
      const hasAny = !isBlank(opening.width) || !isBlank(opening.height) || !isBlank(opening.qty) || !isBlank(opening.title);
      if (!hasAny) return;
      const width = num(opening.width);
      const height = num(opening.height);
      const qty = num(opening.qty);
      if (!(width > 0) || !(height > 0) || !(qty > 0) || Math.round(qty) !== qty) {
        add('warning', 'OPENING_INVALID', 'Проём ' + (index + 1) + ': ширина, высота и количество должны быть больше нуля.', opening.uid);
      }
    });

    if (geometry.gross > 0 && geometry.net <= 0) {
      add('warning', 'NET_ZERO', 'Проёмы перекрывают всю площадь стен — расчёт по объёму равен нулю.', 'openings');
    } else if (geometry.openingsArea >= geometry.gross && geometry.gross > 0) {
      add('warning', 'OPENINGS_EXCEED', 'Площадь проёмов больше площади стен. Проверьте размеры.', 'openings');
    }

    if (!layers.length) {
      add('error', 'LAYERS_EMPTY', 'Добавьте хотя бы один слой пирога.', 'layers');
    }

    layers.forEach(function (layer, index) {
      const position = index + 1;
      const material = findMaterial(state.materials, layer.materialId);
      if (!material) {
        add('warning', 'LAYER_NO_MATERIAL', 'Слой ' + position + ': выберите материал из справочника.', layer.uid);
        return;
      }
      if (!(num(layer.consumption) > 0)) {
        add('warning', 'LAYER_NO_QTY', 'Слой ' + position + ' («' + material.name + '»): укажите расход больше нуля.', layer.uid);
      }
      const price = layer.priceOverride === null || layer.priceOverride === undefined || layer.priceOverride === ''
        ? num(material.price)
        : num(layer.priceOverride);
      if (!(price > 0)) {
        add('warning', 'LAYER_NO_PRICE', 'Слой ' + position + ' («' + material.name + '»): цена не задана.', layer.uid);
      }
    });

    const errors = issues.filter(function (issue) { return issue.level === 'error'; });
    return { issues: issues, errors: errors, isValid: errors.length === 0 };
  }

  function decimalString(value, digits) {
    return String(round(value, digits === undefined ? 2 : digits)).replace('.', ',');
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? '' : String(value);
    if (/[";\r\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function buildCsv(state, estimate, meta) {
    const info = meta || {};
    const calc = estimate || computeEstimate(state);
    const rows = [];
    const push = function () { rows.push(Array.prototype.slice.call(arguments)); };

    push('Расчёт стоимости пирога стены', 'модульное здание на металлокаркасе');
    push('Дата расчёта', info.date || new Date().toLocaleDateString('ru-RU'));
    push('Прайс-лист', state.priceDate || '');
    push('');
    push('ПАРАМЕТРЫ ОБЪЕКТА');
    push('Длина стены, м', decimalString(calc.geometry.length));
    push('Высота стены, м', decimalString(calc.geometry.height));
    push('Количество стен, шт.', decimalString(calc.geometry.walls));
    push('Площадь стен (брутто), м²', decimalString(calc.geometry.gross));
    push('Площадь проёмов, м²', decimalString(calc.geometry.openingsArea));
    push('Площадь нетто, м²', decimalString(calc.geometry.net));
    push('Наценка, %', decimalString(calc.markup));
    push('');
    push('ПРОЁМЫ');
    push('Название', 'Ширина, м', 'Высота, м', 'Кол-во', 'Площадь, м²');
    calc.geometry.openings.forEach(function (opening) {
      push(opening.title || 'Проём', decimalString(opening.width), decimalString(opening.height), decimalString(opening.qty, 0), decimalString(opening.area, 3));
    });
    push('Итого проёмов, м²', decimalString(calc.geometry.openingsArea, 3));
    push('');
    push('СЛОИ ПИРОГА');
    push('№', 'Материал', 'Толщина, мм', 'Ед.', 'Расход на м²', 'Цена, ₽/ед.', 'Стоимость, ₽/м²', 'Объём на объект', 'Стоимость на объект, ₽');
    calc.layers.forEach(function (layer, index) {
      push(
        index + 1,
        layer.name,
        decimalString(layer.thickness, 2),
        layer.unit,
        decimalString(layer.consumption, 3),
        decimalString(layer.price, 2),
        decimalString(layer.costPerM2, 2),
        decimalString(layer.quantity, 3) + ' ' + layer.unit,
        decimalString(layer.total, 2)
      );
    });
    push('');
    push('ИТОГИ');
    push('Толщина пирога, мм', decimalString(calc.thickness, 2));
    push('Материалы, ₽/м²', decimalString(calc.materialCostPerM2, 2));
    push('Наценка, %', decimalString(calc.markup, 2));
    push('Цена для клиента, ₽/м²', decimalString(calc.pricePerM2, 2));
    push('Итого на объект, ₽', decimalString(calc.totalPrice, 2));
    push('Наценка на объект, ₽', decimalString(calc.profitTotal, 2));
    push('');
    push('Цены в справочнике демонстрационные. Перед коммерческим предложением обновите закупочные цены и проверьте наценку.');

    return '\uFEFF' + rows.map(function (row) {
      return row.map(csvCell).join(';');
    }).join('\r\n');
  }

  return {
    VERSION: VERSION,
    UNITS: UNITS,
    MATERIALS: MATERIALS,
    TEMPLATES: TEMPLATES,
    makeId: makeId,
    clone: clone,
    parseNumber: parseNumber,
    num: num,
    clamp: clamp,
    round: round,
    templateById: templateById,
    createLayersFromTemplate: createLayersFromTemplate,
    createDefaultState: createDefaultState,
    computeOpenings: computeOpenings,
    computeGeometry: computeGeometry,
    computeLayer: computeLayer,
    computeEstimate: computeEstimate,
    validate: validate,
    decimalString: decimalString,
    buildCsv: buildCsv
  };
});
