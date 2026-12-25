/*
 * Проверка расчётного ядра без браузера: node tests/wall-calc-engine.test.js
 * Покрывает геометрию, послойные формулы, наценку, валидацию и выгрузку CSV.
 */
'use strict';

const assert = require('assert');
const Calc = require('../assets/js/wall-calc-engine.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('✓ ' + name);
  } catch (error) {
    console.error('✗ ' + name);
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
}

function near(actual, expected, epsilon) {
  const tolerance = epsilon === undefined ? 1e-6 : epsilon;
  assert.ok(Math.abs(actual - expected) <= tolerance, 'ожидалось ' + expected + ', получено ' + actual);
}

test('парсер чисел понимает запятую, пробелы и мусор', () => {
  assert.strictEqual(Calc.parseNumber('1,5'), 1.5);
  assert.strictEqual(Calc.parseNumber(' 1 250 '), 1250);
  assert.strictEqual(Calc.parseNumber('2.75'), 2.75);
  assert.ok(Number.isNaN(Calc.parseNumber('abc')));
  assert.ok(Number.isNaN(Calc.parseNumber('')));
  assert.strictEqual(Calc.num('abc', 7), 7);
});

test('геометрия: брутто, проёмы и нетто', () => {
  const geometry = Calc.computeGeometry({
    length: 6,
    height: 3,
    walls: 4,
    openings: [
      { width: 0.9, height: 2.1, qty: 1 },
      { width: 1.2, height: 1.2, qty: 2 }
    ]
  });
  near(geometry.gross, 72);
  near(geometry.openingsArea, 4.77, 1e-9);
  near(geometry.net, 67.23, 1e-9);
});

test('площадь нетто не уходит в минус', () => {
  const geometry = Calc.computeGeometry({
    length: 2,
    height: 2,
    walls: 1,
    openings: [{ width: 5, height: 5, qty: 1 }]
  });
  assert.strictEqual(geometry.net, 0);
});

test('стоимость слоя: расход × цена и на весь объём', () => {
  const material = { id: 'm', name: 'Профлист', unit: 'м²', price: 720 };
  const layer = Calc.computeLayer({ materialId: 'm', consumption: 1.1, thickness: 0.45, priceOverride: null }, [material], 67.23);
  near(layer.costPerM2, 792);
  near(layer.total, 792 * 67.23, 1e-9);
  near(layer.quantity, 1.1 * 67.23, 1e-9);
  assert.strictEqual(layer.hasOverride, false);
});

test('своя цена слоя переопределяет справочник', () => {
  const material = { id: 'm', name: 'Профлист', unit: 'м²', price: 720 };
  const layer = Calc.computeLayer({ materialId: 'm', consumption: 1, priceOverride: 900 }, [material], 10);
  assert.strictEqual(layer.price, 900);
  assert.strictEqual(layer.costPerM2, 900);
  assert.strictEqual(layer.hasOverride, true);
});

test('итог базового пирога: материалы, наценка, объём', () => {
  const state = Calc.createDefaultState();
  const estimate = Calc.computeEstimate(state);
  near(estimate.geometry.net, 67.23, 1e-9);
  near(estimate.materialCostPerM2, 5521.5, 1e-9);
  near(estimate.materialCostTotal, 5521.5 * 67.23, 1e-6);
  near(estimate.markup, 15);
  near(estimate.pricePerM2, 5521.5 * 1.15, 1e-9);
  near(estimate.totalPrice, 5521.5 * 1.15 * 67.23, 1e-6);
  near(estimate.profitTotal, estimate.totalPrice - estimate.materialCostTotal, 1e-6);
  near(estimate.thickness, 217.3, 1e-9);
  assert.ok(estimate.layers.length >= 12, 'в базовом наборе должно быть 12+ слоёв');
});

test('изменение цены в справочнике пересчитывает слои без своей цены', () => {
  const state = Calc.createDefaultState();
  const before = Calc.computeEstimate(state).materialCostPerM2;
  state.materials.find((material) => material.id === 'prof-c8').price += 100;
  const after = Calc.computeEstimate(state).materialCostPerM2;
  near(after - before, 1.1 * 100, 1e-9);

  // Слой со своей ценой не должен реагировать на справочник.
  state.layers.find((layer) => layer.materialId === 'prof-c8').priceOverride = 500;
  const overridden = Calc.computeEstimate(state).materialCostPerM2;
  state.materials.find((material) => material.id === 'prof-c8').price += 100;
  near(Calc.computeEstimate(state).materialCostPerM2, overridden, 1e-9);
});

test('наценка ограничена и не ломает итог', () => {
  const state = Calc.createDefaultState();
  state.object.markup = 1000;
  const estimate = Calc.computeEstimate(state);
  assert.strictEqual(estimate.markup, 500);
});

test('валидация ловит ошибки параметров объекта', () => {
  const state = Calc.createDefaultState();
  state.object.length = 0;
  state.object.height = '';
  state.object.walls = 2.5;
  state.object.markup = -5;
  const result = Calc.validate(state);
  const codes = result.issues.map((issue) => issue.code);
  assert.strictEqual(result.isValid, false);
  ['OBJ_LENGTH', 'OBJ_HEIGHT', 'OBJ_WALLS', 'OBJ_MARKUP'].forEach((code) => {
    assert.ok(codes.includes(code), 'нет ошибки ' + code);
  });
});

test('валидация предупреждает о пустых слоях и проёмах больше стен', () => {
  const state = Calc.createDefaultState();
  state.layers = [];
  state.openings = [{ uid: 'o1', title: 'Витрина', width: 10, height: 10, qty: 1 }];
  const result = Calc.validate(state);
  const codes = result.issues.map((issue) => issue.code);
  assert.ok(codes.includes('LAYERS_EMPTY'));
  assert.ok(codes.includes('OPENINGS_EXCEED') || codes.includes('NET_ZERO'));
});

test('валидация отмечает слой без материала и нулевой расход', () => {
  const state = Calc.createDefaultState();
  state.layers[0].materialId = '';
  state.layers[1].consumption = 0;
  const result = Calc.validate(state);
  const codes = result.issues.map((issue) => issue.code);
  assert.ok(codes.includes('LAYER_NO_MATERIAL'));
  assert.ok(codes.includes('LAYER_NO_QTY'));
});

test('корректный базовый расчёт проходит валидацию', () => {
  const result = Calc.validate(Calc.createDefaultState());
  assert.strictEqual(result.isValid, true, JSON.stringify(result.issues));
  assert.strictEqual(result.issues.length, 0);
});

test('CSV: BOM, разделитель ; и десятичная запятая', () => {
  const state = Calc.createDefaultState();
  const estimate = Calc.computeEstimate(state);
  const csv = Calc.buildCsv(state, estimate, { date: '25.12.2026' });
  assert.ok(csv.startsWith('\uFEFF'), 'нет BOM для Excel');
  assert.ok(csv.includes('ПАРАМЕТРЫ ОБЪЕКТА'));
  assert.ok(csv.includes('СЛОИ ПИРОГА'));
  assert.ok(csv.includes('Профлист С8 оцинкованный 0,45 мм'));
  assert.ok(csv.includes('5521,5') || csv.includes('5521,50'), 'нет себестоимости за м²');
  assert.ok(csv.includes('67,23'), 'нет площади нетто');
  assert.ok(csv.split('\r\n').length > 20);
  assert.ok(csv.includes(';'));
});

test('шаблоны пирога применяются и содержат материалы справочника', () => {
  const materialIds = new Set(Calc.MATERIALS.map((material) => material.id));
  Calc.TEMPLATES.forEach((template) => {
    assert.ok(template.layers.length >= 6, 'шаблон ' + template.id + ' слишком короткий');
    template.layers.forEach((layer) => {
      assert.ok(materialIds.has(layer.materialId), 'нет материала ' + layer.materialId + ' в справочнике');
      assert.ok(layer.consumption > 0, 'нулевой расход в шаблоне ' + template.id);
    });
  });
  const layers = Calc.createLayersFromTemplate('cold-100');
  assert.ok(layers.every((layer) => layer.uid && layer.priceOverride === null));
});

console.log('\nПройдено тестов: ' + passed);
