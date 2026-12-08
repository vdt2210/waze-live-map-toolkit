const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const installNativeTooltip = require('./native-tooltip-runtime.cjs');
const source = fs.readFileSync(path.join(__dirname, '..', 'waze-live-map-toolkit.user.js'), 'utf8');
const controls = `<div class="wz-desktop-controls" style="bottom:130px"><div class="wz-custom-controls-wrapper"><div class="wz-map-control-container">
  <div class="wz-map-control-container"><div><button class="wz-control-button is-available" data-event-action="geolocation_request"><i class="w-icon-recenter"></i></button></div></div>
  </div></div></div><div class="wz-map-ol-zoom-control"><a href="#zoomIn" class="wz-map-ol-zoom-in"></a><a href="#zoomOut" class="wz-map-ol-zoom-out"></a></div>`;
const dom = new JSDOM(`<html lang="en"><head></head><body><script id="i18n-strings" type="application/json">{"locale":"en"}</script><div id="map">${controls}</div></body></html>`, {
  url: 'https://www.waze.com/live-map', runScripts: 'outside-only',
});
const { window } = dom;
const { document } = window;
const warnings = [];
window.console.warn = (...args) => warnings.push(args);
const mapData = require('./native-map-data-runtime.cjs')(window);
const nativeTooltip = installNativeTooltip(window, { http: mapData.http });
let zoomHeight = 14.4;
const rect = window.HTMLElement.prototype.getBoundingClientRect;
window.HTMLElement.prototype.getBoundingClientRect = function () {
  if (this.id === 'waze-map-zoom-value') return { ...rect.call(this), height: zoomHeight };
  return rect.call(this);
};
const resizeObservers = [];
window.ResizeObserver = class {
  constructor(callback) { this.callback = callback; resizeObservers.push(this); }
  observe(element) { this.element = element; }
  disconnect() { this.element = null; }
};
const frames = [];
window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
const timers = new Map();
let timerId = 0;
window.setTimeout = (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; };
window.clearTimeout = (id) => timers.delete(id);
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 15));
  for (let count = 0; frames.length && count < 10; count++) {
    frames.splice(0).forEach((callback) => callback());
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  // React schedules independent roots separately (zoom value and refresh).
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(frames.length, 0, 'map controls must not create an observer loop');
}
function events() {
  const listeners = [];
  return {
    listeners,
    register(name, scope, handler) { listeners.push({ name, scope, handler }); },
    unregister(name, scope, handler) {
      const index = listeners.findIndex((entry) => entry.name === name && entry.scope === scope && entry.handler === handler);
      assert.notEqual(index, -1, 'unregister the same callback and scope');
      listeners.splice(index, 1);
    },
    emit(name, event = {}) { listeners.slice().filter((entry) => entry.name === name).forEach((entry) => entry.handler.call(entry.scope, event)); },
  };
}
let zoom = 17;
const resolutions = Array.from({ length: 18 }, (_, z) => 156543.03390625 / 2 ** z);
const layer = {
  resolutions, numZoomLevels: 18, minResolution: resolutions[17], events: events(),
  redraw(force) { redraws.push(force); return true; },
};
const redraws = [];
const ol = {
  baseLayer: layer, div: document.getElementById('map'), events: events(),
  getMinZoom: () => 3,
  setCenter(center, value) { zoom = value; this.events.emit('zoomend'); },
};
const map = {
  minZoomLevel: 3, maxZoomLevel: 17,
  getZoom: () => zoom, getOLMap: () => ol,
  getLayerByName: (name) => name === 'LIVEMAP_TILES' ? layer : null,
};
let recenter = document.querySelector('button.wz-control-button');
const tooltipFiber = recenter.__reactFiber$test.return;
const provider = { memoizedProps: { value: map } };
mapData.attach(map, provider);
tooltipFiber.return = provider;
const refresh = () => document.getElementById('waze-map-refresh');
const value = () => document.getElementById('waze-map-zoom-value');
const signal = () => window.dispatchEvent(new window.Event('pageshow'));

(async () => {
  // Native controls can commit before their map context and runtime are ready.
  // These assignments deliberately produce no DOM mutations or navigation events.
  const chunks = window.webpackChunklivemap;
  provider.memoizedProps.value = null;
  delete window.webpackChunklivemap;
  layer.loading = true;
  layer.numLoadingTiles = 3;
  window.eval(source);
  await settle();
  const retries = () => [...timers.entries()].filter(([, timer]) => timer.delay === 100);
  const fireRetry = () => {
    assert.equal(retries().length, 1, 'only one readiness retry may be pending');
    const [id, timer] = retries()[0];
    timers.delete(id);
    timer.callback();
  };
  const pendingRefresh = refresh();
  const pendingValue = value();
  const pendingZoomText = pendingValue?.firstElementChild;
  assert.ok(pendingRefresh, 'refresh UI mounts before map context/runtime exist');
  assert.ok(pendingRefresh.querySelector('.w-icon-refresh'));
  assert.equal(pendingRefresh.getAttribute('data-disabled'), 'true');
  assert.equal(pendingValue.textContent, '--');
  pendingRefresh.click();
  assert.equal(redraws.length, 0, 'pending refresh must not access the map');
  assert.equal(ol.events.listeners.length, 0);
  assert.equal(layer.events.listeners.length, 0);
  assert.equal(map.maxZoomLevel, 17, 'showing UI alone does not alter map configuration');
  assert.equal(retries().length, 1);
  // Even repeated mount signals must not extend a failed startup forever.
  for (let attempt = 0; attempt < 150; attempt++) {
    document.querySelector('.wz-custom-controls-wrapper').append(document.createTextNode(''));
    await Promise.resolve();
    frames.splice(0).forEach((callback) => callback());
    fireRetry();
    frames.splice(0).forEach((callback) => callback());
  }
  assert.equal(timers.size, 0, 'give up after 15 seconds of readiness retries');
  assert.equal(refresh(), pendingRefresh, 'retry exhaustion must leave the UI mounted');
  assert.equal(value(), pendingValue);
  assert.equal(value().textContent, '--');
  signal();
  await settle();
  assert.equal(retries().length, 1, 'a new page lifecycle starts a fresh retry budget');
  const now = window.performance.now.bind(window.performance);
  const afterDeadline = now() + 16000;
  window.performance.now = () => afterDeadline;
  fireRetry();
  await settle();
  assert.equal(timers.size, 0, 'a throttled timer must respect the wall-clock deadline');
  window.performance.now = now;
  signal();
  await settle();

  provider.memoizedProps.value = map;
  layer.resolutions = [];
  fireRetry();
  await settle();
  assert.equal(refresh(), pendingRefresh, 'keep UI while waiting for usable layer resolutions');
  assert.equal(refresh().getAttribute('data-disabled'), 'true');
  assert.equal(value().textContent, '--');
  layer.resolutions = resolutions;
  fireRetry();
  await settle();
  assert.equal(refresh(), pendingRefresh);
  assert.equal(value(), pendingValue);
  assert.equal(value().textContent, '17', 'map data does not wait for the tooltip runtime');
  assert.equal(refresh().getAttribute('data-disabled'), 'false');
  assert.equal(ol.events.listeners.length, 3);
  assert.equal(layer.events.listeners.length, 2);
  refresh().focus();
  assert.equal(document.activeElement, pendingRefresh);
  const staleRetry = retries()[0][1].callback;
  window.webpackChunklivemap = chunks;
  fireRetry();
  await settle();
  assert.ok(refresh(), 'mount without another DOM or navigation signal');
  assert.equal(refresh(), pendingRefresh, 'tooltip upgrade preserves the existing button');
  assert.equal(value(), pendingValue, 'tooltip upgrade preserves the existing zoom output');
  assert.ok(value().contains(pendingZoomText), 'tooltip upgrade preserves the zoom text node');
  assert.equal(document.activeElement, pendingRefresh, 'tooltip upgrade preserves keyboard focus');
  assert.equal(value().textContent, '17');
  assert.equal(layer.loading, true, 'mount before tile loading completes');
  assert.equal(layer.numLoadingTiles, 3);
  assert.equal(timers.size, 0, 'successful mount cancels startup retries');
  staleRetry();
  await settle();
  assert.equal(timers.size, 0, 'ignore obsolete callbacks after a successful mount');
  layer.loading = false;
  layer.numLoadingTiles = 0;
  assert.equal(document.querySelector('.wm-routing__title'), null, 'map controls work without a route panel');
  assert.equal(value().textContent, '17');
  assert.equal(value().previousElementSibling.className, 'wz-map-ol-zoom-in');
  assert.equal(value().nextElementSibling.className, 'wz-map-ol-zoom-out');
  assert.equal(map.maxZoomLevel, 19);
  assert.equal(layer.numZoomLevels, 20);
  assert.equal(layer.minResolution, resolutions[17] / 4);
  assert.equal(layer.resolutions[18], resolutions[17] / 2);
  const wrapper = document.querySelector('.wz-custom-controls-wrapper');
  const refreshHost = document.getElementById('waze-map-refresh-host');
  assert.equal(refreshHost.className, 'wz-map-control-container');
  assert.equal(refreshHost.parentElement, wrapper, 'refresh has its own top-level native control container');
  assert.ok(refreshHost.nextElementSibling.contains(recenter), 'refresh is before the outer location container');
  assert.equal(recenter.closest('.wz-map-control-container').previousElementSibling, null, 'do not insert refresh inside the location container');
  assert.equal(document.querySelectorAll('#waze-map-refresh-host').length, 1);
  assert.doesNotMatch(document.getElementById('waze-vehicle-icons-style').textContent, /#waze-map-refresh-host\s*\{[^}]*\b(?:position|width|height):/);
  assert.equal(refresh().className, 'wz-control-button');
  assert.equal(refresh().hasAttribute('title'), false);
  assert.ok(nativeTooltip.renders.some((entry) => entry.text === 'Refresh map' && entry.placement === 'left'));
  assert.ok(nativeTooltip.renders.some((entry) => entry.text === 'Zoom level: 17/19' && entry.placement === 'left'));
  assert.ok(nativeTooltip.renders.every((entry) => entry.delayMs === undefined), 'map tooltips must inherit the Waze default delay');
  const desktop = document.querySelector('.wz-desktop-controls');
  assert.equal(desktop.style.getPropertyValue('--wlmt-controls-bottom'), '130px');
  assert.equal(desktop.style.getPropertyValue('--wlmt-zoom-extra-height'), '15px');
  assert.equal(window.getComputedStyle(value()).padding, '0px');
  assert.equal(desktop.hasAttribute('data-wlmt-map-controls'), true);
  zoomHeight = 31.5;
  resizeObservers[0].callback();
  assert.equal(desktop.style.getPropertyValue('--wlmt-zoom-extra-height'), '32px', 'raise desktop controls by the actual extra zoom height');
  assert.equal(ol.events.listeners.length, 3);
  assert.equal(layer.events.listeners.length, 2);

  // Waze swaps the geolocation glyph for a spinner while locating, then an
  // off glyph on failure or the normal glyph on success. Zoom is independent.
  zoom = 19;
  ol.events.emit('zoomend');
  await settle();
  const originalValue = value();
  const originalRefresh = refresh();
  const originalResolutions = layer.resolutions;
  const originalZoomListener = ol.events.listeners[0];
  for (const [state, glyph] of [
    ['pending', '<span class="wz-spinner"></span>'],
    ['error', '<i class="w-icon-recenter-off w-icon"></i>'],
    ['unavailable', '<i class="w-icon-recenter-off w-icon"></i>'],
    ['updated', '<i class="w-icon-recenter w-icon"></i>'],
  ]) {
    recenter.className = `wz-control-button is-${state}`;
    recenter.innerHTML = glyph;
    await settle();
    assert.equal(value(), originalValue, `keep zoom mounted during geolocation ${state}`);
    assert.equal(refresh(), originalRefresh);
    assert.equal(value().textContent, '19');
    assert.equal(zoom, 19);
    assert.equal(map.maxZoomLevel, 19);
    assert.equal(layer.resolutions, originalResolutions);
    assert.equal(ol.events.listeners[0], originalZoomListener);
  }
  for (const outcome of ['error', 'updated']) {
    zoom = 19;
    recenter.click();
    assert.equal(zoom, 19, 'clicking location must not zoom before a result');
    recenter.className = 'wz-control-button is-pending';
    recenter.innerHTML = '<span class="wz-spinner"></span>';
    await settle();
    assert.equal(zoom, 19, 'keep zoom while locating');
    recenter.className = `wz-control-button is-${outcome}`;
    recenter.innerHTML = outcome === 'error'
      ? '<i class="w-icon-recenter-off w-icon"></i>'
      : '<i class="w-icon-recenter w-icon"></i>';
    await settle();
    assert.equal(zoom, outcome === 'updated' ? 16 : 19, 'zoom only after successful location');
  }
  zoom = 19;
  ol.events.emit('zoomend');
  await settle();
  const replacementLocation = recenter.cloneNode(true);
  replacementLocation.__reactFiber$test = recenter.__reactFiber$test;
  recenter.replaceWith(replacementLocation);
  recenter = replacementLocation;
  await settle();
  assert.equal(value(), originalValue, 'replacing only the geolocation button must reuse zoom controls');
  assert.equal(refresh(), originalRefresh);
  assert.equal(ol.events.listeners[0], originalZoomListener);

  // Native clicks, wheel and pinch all result in the same OpenLayers zoomend event.
  for (const level of [18, 19, 18, 3]) {
    zoom = level;
    ol.events.emit('zoomend');
    await settle();
    assert.equal(value().textContent, String(level));
    assert.equal(document.querySelector('.wz-map-ol-zoom-in').getAttribute('data-disabled'), String(level === 19));
    assert.equal(document.querySelector('.wz-map-ol-zoom-out').getAttribute('data-disabled'), String(level === 3));
  }
  const before = { zoom, url: window.location.href };
  refresh().click(); refresh().click();
  await settle();
  assert.deepEqual(redraws, [true], 'refresh forces new tile URLs and ignores repeated clicks while loading');
  assert.equal(refresh().getAttribute('data-busy'), 'true');
  assert.ok(refresh().querySelector('span.wz-spinner'));
  assert.equal(refresh().querySelector('.w-icon-refresh'), null);
  assert.equal(refresh().getAttribute('data-disabled'), 'true');
  refresh().click();
  assert.deepEqual(redraws, [true], 'spinner state keeps repeated clicks blocked');
  assert.equal(zoom, before.zoom);
  assert.equal(window.location.href, before.url);
  layer.events.emit('loadend');
  await settle();
  assert.equal(refresh().getAttribute('data-busy'), 'false');
  assert.equal(refresh().querySelector('.wz-spinner'), null);
  assert.ok(refresh().querySelector('i.w-icon-refresh'));
  assert.equal(timers.size, 0);

  // Keyboard-focus tooltip uses Waze's own portal and can be dismissed with Escape.
  refresh().focus();
  await settle();
  assert.equal(document.querySelector('.waze-tooltip').textContent, 'Refresh map');
  refresh().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
  assert.equal(document.querySelector('.waze-tooltip'), null);
  value().firstElementChild.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: null }));
  await settle();
  assert.equal(document.querySelector('.waze-tooltip').textContent, 'Zoom level: 3/19');
  value().firstElementChild.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
  await settle();
  assert.equal(document.querySelector('.waze-tooltip'), null);

  refresh().click();
  [...timers.values()].filter((timer) => timer.delay === 15000).forEach((timer) => timer.callback());
  await settle();
  assert.equal(refresh().getAttribute('data-busy'), 'false');
  refresh().click();
  layer.events.emit('loadend');
  await settle();

  const originalRedraw = layer.redraw;
  layer.redraw = () => false;
  refresh().click();
  await settle();
  assert.equal(timers.size, 0, 'a redraw that cannot start must not leave a pending timeout');
  layer.redraw = originalRedraw;

  document.getElementById('i18n-strings').firstChild.data = '{"locale":"vi"}';
  await settle();
  const firstButton = refresh();
  signal(); signal();
  await settle();
  assert.equal(refresh(), firstButton);
  assert.equal(ol.events.listeners.length, 3, 'repeated mounts reuse map listeners');

  // Prefer the committed fiber tree to an obsolete map context.
  const staleMap = { ...map, getZoom: () => 99 };
  const root = { stateNode: {} };
  const committed = { stateNode: recenter, return: { dependencies: { firstContext: { memoizedValue: map } } } };
  root.stateNode.current = { child: committed };
  committed.sibling = mapData.fiber;
  recenter.__reactFiber$test = { return: { memoizedProps: { value: staleMap }, return: root } };
  signal();
  await settle();
  assert.equal(value().textContent, '3');
  assert.equal(refresh(), firstButton);

  // A missing bridge releases map resources but leaves the same UI awaiting recovery.
  refresh().click();
  const currentFiber = recenter.__reactFiber$test;
  delete recenter.__reactFiber$test;
  zoom = 19;
  signal();
  await settle();
  assert.equal(refresh(), firstButton);
  assert.equal(value(), originalValue);
  assert.equal(refresh().getAttribute('data-disabled'), 'true');
  assert.equal(value().textContent, '--', 'do not leave a stale zoom value after map loss');
  refresh().click();
  assert.equal([...timers.values()].filter((timer) => timer.delay === 15000).length, 0);
  assert.equal(ol.events.listeners.length, 0);
  assert.equal(layer.events.listeners.length, 0);
  assert.equal(layer.resolutions, resolutions);
  assert.equal(layer.numZoomLevels, 18);
  assert.equal(map.maxZoomLevel, 17);
  assert.equal(zoom, 17, 'restore a valid zoom when the bridge disappears');
  assert.equal([...timers.values()].filter((timer) => timer.delay === 15000).length, 0,
    'bridge loss releases refresh timeouts');
  assert.equal(retries().length, 1, 'bridge loss starts a bounded recovery retry');
  window.dispatchEvent(new window.Event('pagehide'));
  assert.equal(timers.size, 0, 'leaving the page cancels readiness retries');
  // A mount queued before pagehide must not restart retries after leaving.
  document.querySelector('.wz-custom-controls-wrapper').append(document.createTextNode(''));
  await settle();
  assert.equal(timers.size, 0);
  signal();
  await settle();
  assert.equal(retries().length, 1);
  assert.equal(document.querySelector('.waze-tooltip'), null);
  assert.equal(resizeObservers[0].element, originalValue, 'layout stays active for pending UI');
  assert.equal(desktop.hasAttribute('data-wlmt-map-controls'), true);
  recenter.__reactFiber$test = currentFiber;
  fireRetry();
  await settle();
  assert.equal(refresh(), firstButton, 'map recovery reuses the pending refresh button');
  assert.equal(value(), originalValue);
  assert.equal(value().textContent, '17');
  assert.equal(refresh().getAttribute('data-disabled'), 'false');
  assert.equal(ol.events.listeners.length, 3);
  assert.equal(layer.events.listeners.length, 2);
  assert.equal(timers.size, 0);

  // Native controls can be replaced without duplicating our controls or events.
  document.getElementById('map').innerHTML = controls;
  const nextRecenter = document.querySelector('button.wz-control-button');
  nextRecenter.__reactFiber$test = { return: tooltipFiber };
  await settle();
  assert.equal(document.querySelectorAll('#waze-map-refresh').length, 1);
  assert.equal(document.querySelectorAll('#waze-map-zoom-value').length, 1);
  assert.equal(ol.events.listeners.length, 3);
  document.getElementById('map').remove();
  await settle();
  assert.equal(ol.events.listeners.length, 0);
  assert.equal(layer.events.listeners.length, 0);
  assert.equal(timers.size, 0, 'detached native controls leave no startup timer');
  assert.equal(desktop.hasAttribute('data-wlmt-map-controls'), false);
  assert.equal(resizeObservers[0].element, null);

  // Removing a pending shell must also release its retry and layout observer.
  const pendingMap = document.createElement('div');
  pendingMap.id = 'map';
  pendingMap.innerHTML = controls;
  document.body.append(pendingMap);
  signal();
  await settle();
  assert.ok(refresh());
  assert.equal(value().textContent, '--');
  assert.equal(refresh().getAttribute('data-disabled'), 'true');
  assert.equal(retries().length, 1);
  const lastObserver = resizeObservers.at(-1);
  pendingMap.remove();
  await settle();
  assert.equal(refresh(), null);
  assert.equal(value(), null);
  assert.equal(timers.size, 0);
  assert.equal(lastObserver.element, null);
  assert.equal(warnings.length, 2, 'only the intentionally timed-out and failed tile refreshes should warn');
  console.log('PASS: map-only native controls, zoom 19 and event updates, forced tile refresh, busy/retry, keyboard tooltip, translations, committed map context and lifecycle cleanup.');
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => window.close());
