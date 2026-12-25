/*
 * Smoke-тест интерфейса калькулятора в jsdom: node tests/calculator-ui.test.js
 * Требуется jsdom (не входит в проект): npm install --no-save jsdom
 */
'use strict';

const assert = require('assert');
const path = require('path');
const { JSDOM } = require('jsdom');

const norm = (value) => String(value || '').replace(/\u00a0/g, ' ').trim();
const text = (document, id) => norm(document.getElementById(id) && document.getElementById(id).textContent);

(async () => {
  const dom = await JSDOM.fromFile(path.join(__dirname, '..', 'calculator.html'), {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true
  });
  await new Promise((resolve) => dom.window.addEventListener('load', resolve));
  await new Promise((resolve) => setTimeout(resolve, 300));

  const { window } = dom;
  const { document } = window;
  const set = (element, value, type) => {
    element.value = value;
    element.dispatchEvent(new window.Event(type || 'input', { bubbles: true }));
  };

  assert.strictEqual(document.querySelectorAll('#layers-body tr').length, 14, 'базовый набор слоёв');
  assert.strictEqual(document.querySelectorAll('#openings-body tr').length, 2, 'проёмы по умолчанию');
  assert.strictEqual(text(document, 'geo-net'), '67,23 м²', 'площадь нетто');
  assert.ok(text(document, 'sum-price-m2').startsWith('6 349'), 'цена за м² с наценкой');
  assert.ok(text(document, 'sum-price-total').startsWith('426 8'), 'итого на объект');
  assert.ok(text(document, 'sum-thickness').startsWith('217'), 'толщина пирога');
  assert.ok(text(document, 'issues').includes('Проверка пройдена'), 'статус проверки');
  assert.strictEqual(document.querySelectorAll('#materials-body tr').length, 23, 'справочник цен');

  // Живые формулы: наценка
  set(document.getElementById('obj-markup'), '0');
  assert.ok(text(document, 'sum-price-m2').startsWith('5 521'), 'наценка 0 %');

  // Проёмы
  document.getElementById('add-opening').click();
  const opening = document.querySelectorAll('#openings-body tr')[2];
  set(opening.querySelector('[data-field="width"]'), '2');
  assert.ok(text(document, 'geo-openings').startsWith('6,77'), 'площадь проёмов');

  // Правка слоя
  const row = document.querySelector('#layers-body tr');
  set(row.querySelector('[data-field="consumption"]'), '2');
  assert.strictEqual(norm(row.querySelector('[data-calc="costM2"]').textContent), '1 440,00', 'стоимость слоя');

  // Своя цена и возврат из справочника
  const price = row.querySelector('[data-field="price"]');
  set(price, '800');
  assert.strictEqual(row.querySelector('[data-action="reset-price"]').hidden, false, 'кнопка возврата цены');
  row.querySelector('[data-action="reset-price"]').click();
  assert.strictEqual(price.value, '720', 'цена из справочника');

  // Правка справочника пересчитывает слой
  const profRow = Array.prototype.find.call(document.querySelectorAll('#materials-body tr'), function (tr) {
    return tr.querySelector('[data-field="name"]').value.indexOf('Профлист С8 оцинкованный') !== -1;
  });
  set(profRow.querySelector('[data-field="price"]'), '820');
  assert.strictEqual(row.querySelector('[data-field="price"]').value, '820', 'цена слоя обновилась из справочника');
  assert.strictEqual(norm(row.querySelector('[data-calc="costM2"]').textContent), '1 640,00');

  // Валидация
  set(document.getElementById('obj-length'), '0');
  assert.strictEqual(document.getElementById('err-length').hidden, false, 'ошибка длины');
  assert.strictEqual(document.getElementById('obj-length').getAttribute('aria-invalid'), 'true');
  set(document.getElementById('obj-length'), '6');
  assert.strictEqual(document.getElementById('err-length').hidden, true, 'ошибка снята');

  // Шаблон
  const template = document.getElementById('template-select');
  template.value = 'warm-200';
  template.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.strictEqual(document.querySelectorAll('#layers-body tr').length, 13, 'слои шаблона 200 мм');
  assert.ok(text(document, 'sum-thickness').startsWith('267'), 'толщина 200 мм: ' + text(document, 'sum-thickness'));

  // Мобильная плашка итогов
  assert.ok(/^\d[\d\s]*\s₽$/.test(text(document, 'mobile-total')), 'итог для мобильной плашки: ' + text(document, 'mobile-total'));

  console.log('✓ UI-тест пройден');
  dom.window.close();
})().catch((error) => {
  console.error('✗ UI-тест не пройден');
  console.error(error);
  process.exit(1);
});
