const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const installMapData = require('./native-map-data-runtime.cjs');
const installTooltip = require('./native-tooltip-runtime.cjs');
const source = fs.readFileSync(path.join(__dirname, '..', 'waze-live-map-toolkit.user.js'), 'utf8');
function events() {
  const listeners = new Set();
  return {
    register(name, scope, callback) { listeners.add({ name, scope, callback }); },
    unregister(name, scope, callback) { for (const entry of listeners) if (entry.name === name && entry.scope === scope && entry.callback === callback) listeners.delete(entry); },
    emit(name) { for (const entry of [...listeners]) if (entry.name === name) entry.callback.call(entry.scope, {}); },
  };
}
async function setup(withRoute = true, withTooltip = true, savedAuto = null, { delayedHttp = false } = {}) {
  const dom = new JSDOM(`<html lang="en"><head></head><body><div id="map">
    <div class="wz-map-control-container"><div><button class="wz-control-button" data-event-action="geolocation_request"><i class="w-icon-recenter"></i></button></div></div>
    <div class="wz-map-ol-zoom-control"><a class="wz-map-ol-zoom-in"></a><a class="wz-map-ol-zoom-out"></a></div>
    </div><div class="wm-cards ${withRoute ? 'is-destination with-routing' : ''}"><div class="wm-routing"><div class="wm-routing__title"></div><div id="search-suggestions"></div>
    <div class="wm-routes__header wm-routing__reducer"><h2 class="wm-routes__title">Routes</h2></div></div></div></body></html>`, {
    url: 'https://www.waze.com/live-map' + (withRoute ? '?from=ll.1,2&to=ll.3,4&rp_vehicleType=TAXI&rp_options=AVOID_FERRIES:t&time=1234' : ''),
    runScripts: 'outside-only',
  });
  const { window } = dom, { document } = window;
  let now = 1000000;
  window.Date.now = () => now;
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  if (savedAuto !== null) window.localStorage.setItem('wlmtAutoRefresh', savedAuto);
  const warnings = [];
  window.console.warn = (...args) => warnings.push(args);
  const data = installMapData(window, { autoComplete: false });
  installTooltip(window, { http: data.http });
  let webpackRequire;
  window.webpackChunklivemap.push([[], {}, (require) => { webpackRequire = require; }]);
  const httpFactory = webpackRequire.m.http_test;
  let moduleScans = 0, discoveryTime = 0;
  if (delayedHttp) {
    delete webpackRequire.m.http_test;
    window.performance.now = () => discoveryTime;
    webpackRequire.m = new Proxy(webpackRequire.m, {
      ownKeys(target) { moduleScans++; return Reflect.ownKeys(target); },
    });
  }
  const frames = [], timers = new Map();
  let timerId = 0;
  window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  window.setTimeout = (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; };
  window.clearTimeout = (id) => timers.delete(id);
  const settle = async () => {
    for (let count = 0; count < 8; count++) {
      await new Promise((resolve) => setTimeout(resolve, 8));
      frames.splice(0).forEach((callback) => callback());
    }
  };
  const tickRoute = async () => {
    for (const [id, timer] of [...timers]) if (timer.delay === 150) { timers.delete(id); timer.callback(); }
    await settle();
  };
  const resolutions = Array.from({ length: 18 }, (_, zoom) => 156543.03390625 / 2 ** zoom);
  let tileRequests = 0;
  const layer = { resolutions, numZoomLevels: 18, minResolution: resolutions[17], events: events(), redraw(force) { assert.equal(force, true); tileRequests++; return true; } };
  const fits = [];
  const ol = { baseLayer: layer, events: events(), div: document.getElementById('map'), getMinZoom: () => 3 };
  const map = { maxZoomLevel: 17, minZoomLevel: 3, getZoom: () => 17, getOLMap: () => ol,
    getLayerByName: (name) => name === 'LIVEMAP_TILES' ? layer : null,
    zoomToExtent(bounds) { fits.push(bounds); },
  };
  const fit = map.zoomToExtent;
  const routeA = () => ({ name: 'A', latLngs: [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }] });
  const routeB = () => ({ name: 'B', latLngs: [{ lat: 1, lng: 2 }, { lat: 2, lng: 5 }, { lat: 3, lng: 4 }] });
  let routing = { from: { latLng: { lat: 1, lng: 2 } }, to: { latLng: { lat: 3, lng: 4 } },
    routes: [routeA(), routeB()], at: '1234', reverse: false, locked: false };
  routing.highlightedRoute = routing.routes[1];
  const store = { state: { routing }, dispatch(action) { assert.equal(action.type, 'HIGHLIGHT'); routing.highlightedRoute = action.payload; } };
  const root = { memoizedProps: { value: map }, dependencies: { firstContext: { memoizedValue: store } } };
  data.attach(map, root);
  const recenter = document.querySelector('.wz-control-button');
  if (!withTooltip) recenter.__reactFiber$test.return.type = null;
  recenter.__reactFiber$test.return.return = root;
  const routes = [];
  function attachRoute() {
    const snapshot = routing;
    const effect = { tag: 8, deps: [snapshot.from.latLng, snapshot.to.latLng, snapshot.at, snapshot.reverse],
      create() {
        snapshot.locked = true;
        const request = {
          complete() {
            snapshot.routes = [routeA(), routeB()]; snapshot.highlightedRoute = snapshot.routes[0]; snapshot.locked = false;
            map.zoomToExtent([2, 1, 5, 3]);
          },
          fail() { snapshot.error = new Error('routing failed'); snapshot.locked = false; },
          cancel() { request.cancelled = true; },
        };
        routes.push(request);
        return request.cancel;
      },
    };
    effect.next = effect;
    document.querySelector('.wm-routing__title').__reactFiber$test = { memoizedProps: { value: routing }, updateQueue: { lastEffect: effect } };
  }
  if (withRoute) attachRoute();
  window.refreshMetrics = { routeReads: 0, schedules: 0 };
  window.eval(source
    .replace('function routeBridge() {', 'function routeBridge() { window.refreshMetrics.routeReads++;')
    .replace('function scheduleAutoRefresh(state) {', 'function scheduleAutoRefresh(state) { window.refreshMetrics.schedules++;')
    .replace('  // Waze mounts and replaces', '  window.refreshTest = { state: () => mapControl, scheduleAutoRefresh, mountMapControls, nativeMapHttpClient };\n  // Waze mounts and replaces'));
  await settle();
  return { window, document, data, layer, map, fit, fits, routes, timers, warnings, root, settle, tickRoute,
    moduleScans: () => moduleScans,
    advanceDiscovery(ms) { discoveryTime += ms; },
    installHttp() { webpackRequire.m.http_test = httpFactory; },
    autoButton: () => document.getElementById('waze-map-auto-refresh'),
    async advance(ms) {
      now += ms;
      const id = window.refreshTest.state()?.autoTimer;
      if (timers.has(id)) { const timer = timers.get(id); timers.delete(id); timer.callback(); }
      await settle();
    },
    setHidden(value) {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new window.Event('visibilitychange'));
    },
    state: () => window.refreshTest.state(), button: () => document.getElementById('waze-map-refresh'),
    routing: () => routing, tileRequests: () => tileRequests,
    changeDestination() { routing = { ...routing, to: { latLng: { lat: 5, lng: 6 } } }; store.state.routing = routing; attachRoute(); },
    close: () => window.close(),
  };
}

(async () => {
  const delayed = await setup(false, false, 'true', { delayedHttp: true });
  try {
    const scans = delayed.moduleScans();
    for (let i = 0; i < 20; i++) delayed.state().updateZoom();
    assert.equal(delayed.moduleScans(), scans, 'repeated updates must not rescan missing HTTP modules during backoff');
    delayed.advanceDiscovery(999);
    assert.equal(delayed.window.refreshTest.nativeMapHttpClient(), null);
    assert.equal(delayed.moduleScans(), scans);
    delayed.advanceDiscovery(1);
    delayed.state().updateZoom();
    assert.equal(delayed.moduleScans(), scans + 1, 'missing modules can be retried after backoff');
    delayed.installHttp();
    delayed.advanceDiscovery(1000);
    delayed.state().updateZoom();
    assert.equal(typeof delayed.state().stopDataTracking, 'function', 'a late HTTP module connects without reloading');
    const connectedScans = delayed.moduleScans();
    delayed.button().click(); await delayed.settle();
    assert.equal(delayed.data.requests.length, 1, 'manual traffic refresh works after delayed discovery');
    assert.equal(delayed.moduleScans(), connectedScans, 'successful discovery is reused');
    delayed.data.requests[0].complete(); delayed.layer.events.emit('loadend'); await delayed.settle();
  } finally { delayed.close(); }
  const scheduled = await setup(true, true, 'true');
  try {
    scheduled.window.refreshMetrics.routeReads = 0;
    scheduled.window.refreshTest.scheduleAutoRefresh(scheduled.state());
    assert.equal(scheduled.window.refreshMetrics.routeReads, 1, 'one routing snapshot per scheduling pass');
    scheduled.window.refreshMetrics.schedules = 0;
    scheduled.window.refreshTest.mountMapControls();
    assert.equal(scheduled.window.refreshMetrics.schedules, 1, 'map control mounting schedules only once');
    scheduled.changeDestination();
    scheduled.routing().locked = true;
    await scheduled.advance(60000);
    assert.equal(scheduled.data.requests.length, 0, 'timer must read current routing lock instead of its scheduling snapshot');
    assert.equal(scheduled.routes.length, 0);
  } finally { scheduled.close(); }
  let t = await setup();
  try {
    const url = t.window.location.href;
    t.button().click(); t.button().click();
    await t.settle();
    assert.equal(t.routes.length, 1, 'route starts while GeoRSS and tiles are still pending');
    assert.equal(t.data.requests.length, 1);
    assert.equal(t.tileRequests(), 1);
    assert.ok(t.data.requests[0].config.params._wlmt, 'manual data refresh uses a fresh cache key');
    const zoomValue = t.document.getElementById('waze-map-zoom-value');
    t.document.querySelector('button[data-event-action="geolocation_request"]').innerHTML = '<span class="wz-spinner"></span>';
    await t.settle();
    assert.equal(t.document.getElementById('waze-map-zoom-value'), zoomValue);
    assert.equal(t.data.requests[0].config.signal.aborted, false, 'geolocation pending must not cancel a running refresh');
    assert.equal(t.button().getAttribute('data-busy'), 'true');
    assert.equal(t.data.http.interceptors.request.handlers.size, 1, 'only the persistent native request observer remains');
    t.map.zoomToExtent([10, 10, 20, 20]);
    assert.equal(t.fits.length, 1, 'unrelated viewport fits remain available');
    t.routes[0].complete();
    assert.equal(t.fits.length, 1, 'native route fitting does not move the current viewport');
    await t.tickRoute();
    assert.equal(t.routing().highlightedRoute.name, 'B', 'preserve the selected alternative by geometry');
    assert.equal(t.map.zoomToExtent, t.fit);
    t.layer.loading = true;
    t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.state().parts.tiles, 'pending', 'old-grid loadend must not finish the new loading grid');
    t.layer.loading = false;
    t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.button().getAttribute('data-busy'), 'true', 'tiles/route finishing must not finish pending GeoRSS');
    t.data.requests[0].complete();
    await t.settle();
    assert.equal(t.button().getAttribute('data-busy'), 'false');
    assert.deepEqual(Object.values(t.state().parts), ['ok', 'ok', 'ok']);
    assert.equal(t.data.closed(), 1, 'close snapshot popup only after a successful data refresh');
    assert.equal(t.window.location.href, url, 'keep all routing preferences and departure time');
    assert.equal(t.data.http.interceptors.response.handlers.size, 1);

    t.button().click(); await t.settle();
    assert.notEqual(t.data.requests[1].config.params._wlmt, t.data.requests[0].config.params._wlmt);
    t.data.requests[1].fail(); t.layer.events.emit('loadend'); t.routes[1].complete();
    await t.tickRoute();
    assert.equal(t.button().getAttribute('data-busy'), 'false');
    assert.equal(t.state().parts.data, 'error', 'detect native GeoRSS failures even though Waze catches them');
    assert.equal(t.state().parts.route, 'ok');
    t.button().dispatchEvent(new t.window.MouseEvent('mouseover', { bubbles: true, relatedTarget: null }));
    await t.settle();
    assert.equal(t.document.querySelector('.waze-tooltip').textContent, 'Refresh map', 'failure details never replace the action tooltip');
    t.button().dispatchEvent(new t.window.MouseEvent('mouseout', { bubbles: true, relatedTarget: t.document.body }));
    await t.settle();

    t.button().click(); await t.settle();
    t.data.requests[2].complete(); t.layer.events.emit('loadend'); t.routes[2].fail();
    await t.tickRoute();
    assert.equal(t.state().parts.route, 'error');
    assert.equal(t.state().parts.data, 'ok');
    assert.equal(t.map.zoomToExtent, t.fit);

    const count = t.tileRequests();
    t.routing().locked = true;
    t.button().click();
    await t.settle();
    assert.equal(t.tileRequests(), count, 'native route loading also prevents a combined duplicate');
    t.routing().locked = false;
  } finally { t.close(); }

  t = await setup();
  try {
    t.button().click(); await t.settle();
    t.changeDestination();
    t.data.requests[0].complete(); t.layer.events.emit('loadend');
    await t.tickRoute();
    assert.equal(t.state().parts.route, 'cancelled');
    assert.equal(t.routing().to.latLng.lat, 5, 'new destination survives the old refresh');
    assert.equal(t.map.zoomToExtent, t.fit);
  } finally { t.close(); }

  t = await setup(false);
  try {
    t.button().click(); await t.settle();
    assert.equal(t.routes.length, 0);
    assert.equal(t.data.refresh.flush, undefined, 'match real Waze Underscore debounce, which has no flush');
    t.data.refresh();
    await t.settle();
    const background = t.data.pending();
    assert.equal(t.data.requests[1].config.params._wlmt, undefined, 'background Waze requests keep their original query');
    t.data.requests[0].complete(); t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.state().parts.data, 'cancelled', 'a newer map load invalidates the older manual result');
    t.data.requests[1].complete(); await background;
    assert.equal(t.data.rendered(), 1, 'only Waze latest viewport data renders');
    assert.equal(t.data.closed(), 0, 'do not close a popup for a superseded result');
    t.button().click(); await t.settle();
    t.data.requests.at(-1).complete();
    t.layer.events.emit('tileerror'); t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.state().parts.tiles, 'error', 'a tile HTTP/image failure must not be reported as success');
    assert.equal(t.state().parts.data, 'ok');
    t.button().click(); await t.settle();
    const last = t.data.requests.at(-1);
    t.document.getElementById('map').remove();
    await t.settle();
    assert.equal(last.config.signal.aborted, true);
    assert.equal(t.data.http.interceptors.response.handlers.size, 0);
    assert.equal(t.timers.size, 0);
  } finally { t.close(); }
  t = await setup(false);
  try {
    const geoFiber = t.root.child;
    t.root.child = null;
    t.button().click(); t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.state().parts.data, 'error', 'missing native GeoRSS bridge must not report a complete map refresh');
    assert.equal(t.state().parts.tiles, 'ok');
    t.root.child = geoFiber;
    t.data.setScheduleError(new Error('native callback failed'));
    t.button().click(); t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.state().parts.data, 'error');
    assert.equal(t.data.http.interceptors.request.handlers.size, 1);
    assert.equal(t.data.http.interceptors.response.handlers.size, 1, 'synchronous native failure also releases response tracking');
    assert.equal(t.button().getAttribute('data-busy'), 'false');
    t.data.setScheduleError(null);
    t.button().click(); await t.settle();
    const timedOut = t.data.requests.at(-1);
    t.layer.events.emit('loadend');
    for (const timer of [...t.timers.values()]) if (timer.delay === 20000) timer.callback();
    await t.settle();
    assert.equal(t.state().parts.data, 'error');
    assert.equal(timedOut.config.signal.aborted, true, 'the data deadline also aborts the outstanding request');
    assert.equal(t.button().getAttribute('data-busy'), 'false');
    assert.equal(t.data.http.interceptors.response.handlers.size, 1);
  } finally { t.close(); }
  t = await setup(false, false);
  try {
    assert.equal(t.state().runtime, null, 'native tooltip component is unavailable');
    assert.equal(t.button().getAttribute('data-disabled'), 'false');
    t.button().click();
    await t.settle();
    assert.equal(t.data.requests.length, 1, 'GeoRSS refresh must not depend on tooltip discovery');
    t.data.requests[0].complete();
    t.layer.events.emit('loadend');
    await t.settle();
    assert.equal(t.state().parts.data, 'ok');
    assert.equal(t.state().parts.tiles, 'ok');
    assert.equal(t.state().busy, false);
    assert.equal(t.warnings.length, 0);
  } finally { t.close(); }

  t = await setup();
  try {
    const button = t.button();
    const recenter = t.document.querySelector('[data-event-action="geolocation_request"]');
    const fiber = recenter.__reactFiber$test;
    button.click();
    await t.settle();
    const run = t.state().run;
    const request = t.data.requests.at(-1);
    assert.notEqual(t.map.zoomToExtent, t.fit, 'route refresh installs its temporary fit guard');
    delete recenter.__reactFiber$test;
    t.window.dispatchEvent(new t.window.Event('pageshow'));
    await t.settle();
    assert.equal(t.button(), button, 'active refresh cancellation preserves the visible button');
    assert.equal(button.getAttribute('data-disabled'), 'true');
    assert.equal(run.controller.signal.aborted, true);
    assert.equal(request.config.signal.aborted, true);
    assert.equal(t.map.zoomToExtent, t.fit, 'disconnect restores the original map fit method');
    assert.equal(t.data.http.interceptors.response.handlers.size, 0);
    recenter.__reactFiber$test = fiber;
    t.window.dispatchEvent(new t.window.Event('pageshow'));
    await t.settle();
    assert.equal(t.button(), button);
    assert.equal(t.state().map, t.map);
    assert.equal(t.state().busy, false);
    assert.equal(t.map.zoomToExtent, t.fit);
    assert.equal(t.warnings.length, 0, 'intentional cancellation must not report failed refreshes');
  } finally { t.close(); }
  t = await setup();
  try {
    assert.equal(t.autoButton().getAttribute('data-enabled'), 'false', 'auto refresh defaults off');
    assert.equal(t.state().autoTimer, null);
    assert.equal(t.autoButton().className, t.button().className, 'reuse native button styling');
    assert.notEqual(t.autoButton().querySelector('svg').lastElementChild.style.display, 'none');
    t.autoButton().click(); await t.settle();
    assert.equal(t.window.localStorage.getItem('wlmtAutoRefresh'), 'true');
    assert.equal(t.autoButton().getAttribute('data-enabled'), 'true');
    assert.equal(t.autoButton().querySelector('svg').lastElementChild.style.display, 'none');
    await t.advance(60000);
    assert.equal(t.data.requests.length, 1);
    assert.equal(t.routes.length, 1);
    assert.equal(t.routing().locked, true, 'auto refresh enters native route loading');
    assert.equal(t.document.getElementById('waze-route-refresh').getAttribute('data-busy'), 'true');
    assert.equal(t.button().getAttribute('data-busy'), 'true');
    assert.equal(t.tileRequests(), 0, 'automatic traffic updates do not redraw tiles');
    await t.advance(60000);
    assert.equal(t.data.requests.length, 1, 'slow jobs never overlap');
    t.routes[0].complete(); t.data.requests[0].complete(); await t.tickRoute();
    assert.equal(t.button().getAttribute('data-busy'), 'false');
    assert.equal(t.routing().highlightedRoute.name, 'B');
    t.setHidden(true);
    assert.equal(t.state().autoTimer, null);
    await t.advance(120000);
    assert.equal(t.data.requests.length, 1);
    t.setHidden(false); await t.advance(0);
    assert.equal(t.data.requests.length, 2, 'returning to an overdue tab starts one refresh');
    t.autoButton().click();
    assert.equal(t.state().autoTimer, null, 'turning off stops scheduling but lets the current job finish');
    t.routes[1].complete(); t.data.requests[1].complete(); await t.tickRoute();
    assert.equal(t.state().autoTimer, null);
    assert.equal(t.window.localStorage.getItem('wlmtAutoRefresh'), 'false');
    t.button().click(); await t.settle();
    assert.equal(t.tileRequests(), 1, 'manual refresh still works with auto off');
    t.routes[2].complete(); t.data.requests[2].complete(); t.layer.events.emit('loadend');
    await t.tickRoute();
  } finally { t.close(); }

  t = await setup(true, true, 'true');
  try {
    assert.equal(t.autoButton().getAttribute('data-enabled'), 'true', 'restore the saved preference');
    await t.advance(30000);
    t.map.getOLMap().events.emit('movestart');
    assert.equal(t.state().autoTimer, null);
    t.map.getOLMap().events.emit('moveend');
    t.data.refresh(); await t.settle();
    assert.equal(t.data.requests.length, 1);
    await t.advance(30000);
    assert.equal(t.routes.length, 0, 'wait for the native data request before starting auto refresh');
    t.button().click(); await t.settle();
    assert.equal(t.data.requests.length, 1, 'manual clicks also avoid native request duplicates');
    t.data.requests[0].complete(); await t.settle();
    await t.advance(0);
    assert.equal(t.routes.length, 1, 'native GeoRSS completion does not postpone an overdue route');
    assert.equal(t.data.requests.length, 1, 'fresh viewport traffic is not loaded twice');
    assert.equal(t.state().parts.data, undefined);
    await t.advance(10000);
    t.routes[0].complete(); await t.tickRoute();
    await t.advance(50000);
    assert.equal(t.data.requests.length, 2);
    assert.equal(t.routes.length, 1, 'fresh routes do not reload for a traffic-only tick');
    assert.equal(t.document.getElementById('waze-route-refresh').getAttribute('data-busy'), 'false');
    t.data.requests[1].fail(); await t.settle();
    assert.equal(t.state().parts.data, 'error');
    await t.advance(0);
    assert.equal(t.data.requests.length, 2, 'failures do not create a tight retry loop');
    await t.advance(10000);
    assert.equal(t.routes.length, 2, 'a traffic failure does not postpone the route deadline');
    t.routes[1].complete(); await t.tickRoute();
    t.window.dispatchEvent(new t.window.Event('pagehide'));
    assert.equal(t.state().autoTimer, null);
    t.window.dispatchEvent(new t.window.Event('pageshow')); await t.settle();
    assert.notEqual(t.state().autoTimer, null);
    t.document.getElementById('map').remove(); await t.settle();
    assert.equal(t.data.http.interceptors.request.handlers.size, 0);
    assert.equal(t.data.http.interceptors.response.handlers.size, 0);
    assert.equal(t.timers.size, 0, 'map removal cleans up movement and auto timers');
  } finally { t.close(); }
  t = await setup(false, true, 'true');
  try {
    t.button().click(); await t.settle();
    t.data.requests[0].complete(); t.layer.events.emit('loadend'); await t.settle();
    await t.advance(59000);
    assert.equal(t.data.requests.length, 1, 'manual refresh resets the automatic deadline');
    t.map.getOLMap().events.emit('movestart');
    await t.advance(2000);
    assert.equal(t.data.requests.length, 1, 'an overdue auto refresh waits for the gesture');
    t.map.getOLMap().events.emit('moveend');
    await t.advance(750);
    assert.equal(t.data.requests.length, 2, 'refresh resumes after the native debounce window');
    assert.equal(t.routes.length, 0, 'map-only mode never requests directions');
    t.data.requests[1].complete(); await t.settle();
    assert.equal(t.tileRequests(), 1, 'only the manual operation redraws tiles');
    Object.defineProperty(t.window, 'localStorage', { configurable: true, get() { throw new Error('denied'); } });
    t.autoButton().click();
    assert.equal(t.autoButton().getAttribute('data-enabled'), 'false', 'storage errors do not prevent toggling');
    assert.equal(t.state().autoTimer, null);
  } finally { t.close(); }
  t = await setup(false, true, 'true');
  try {
    let zoom = 9;
    t.map.getZoom = () => zoom;
    t.map.getOLMap().events.emit('zoomend');
    await t.advance(60000);
    assert.equal(t.state().autoTimer, null, 'low zoom without routes needs no automatic timer');
    assert.equal(t.data.requests.length, 0);
    assert.equal(t.state().busy, false, 'no spinner for a skipped traffic-only update');
    t.button().click(); await t.settle();
    assert.equal(t.tileRequests(), 1, 'manual refresh still reloads tiles at low zoom');
    assert.equal(t.data.requests.length, 0);
    assert.equal(t.data.sequenceRef.current, 0, 'do not invoke the native GeoRSS callback at low zoom');
    t.layer.events.emit('loadend'); await t.settle();
    assert.equal(t.state().busy, false);
    zoom = 10;
    t.map.getOLMap().events.emit('zoomend');
    await t.advance(0);
    assert.equal(t.data.requests.length, 1, 'an overdue traffic update resumes at zoom 10');
    t.data.requests[0].complete(); await t.settle();
    zoom = 19;
    t.map.getOLMap().events.emit('zoomend');
    await t.advance(60000);
    assert.equal(t.data.requests.length, 2, 'traffic refresh stays enabled at maximum zoom');
    t.data.requests[1].complete(); await t.settle();
  } finally { t.close(); }
  t = await setup(true, true, 'true');
  try {
    t.map.getZoom = () => 9;
    t.map.getOLMap().events.emit('zoomend');
    await t.advance(60000);
    assert.equal(t.routes.length, 1, 'routes still refresh below the GeoRSS zoom threshold');
    assert.equal(t.data.requests.length, 0);
    assert.equal(t.state().parts.data, undefined);
    t.routes[0].complete(); await t.tickRoute();
    assert.equal(t.state().busy, false);
    t.button().click(); await t.settle();
    assert.equal(t.tileRequests(), 1);
    assert.equal(t.routes.length, 2);
    assert.equal(t.data.requests.length, 0, 'manual combined refresh uses the same GeoRSS threshold');
    t.layer.events.emit('loadend'); t.routes[1].complete(); await t.tickRoute();
    assert.equal(t.state().busy, false);
  } finally { t.close(); }
  t = await setup();
  try {
    const fit = t.document.getElementById('waze-route-fit');
    const viewport = t.document.getElementById('map');
    viewport.getBoundingClientRect = () => ({left:0, top:0, right:t.window.innerWidth, bottom:t.window.innerHeight, width:t.window.innerWidth, height:t.window.innerHeight});
    t.map.getViewportElement = () => viewport;
    t.document.querySelector('.wm-cards').getBoundingClientRect = () => {
      const left = t.document.documentElement.dir === 'rtl' ? t.window.innerWidth - 386 : 0;
      return {left, top:0, right:left+386, bottom:t.window.innerHeight, width:386, height:t.window.innerHeight};
    };
    assert.ok(fit, 'show fit control for the selected route');
    assert.equal(fit.getAttribute('size'), 'sm');
    assert.equal(fit.getAttribute('color'), 'secondary');
    assert.equal(fit.closest('#waze-route-refresh-host'), t.button().ownerDocument.getElementById('waze-route-refresh-host'));
    const beforeURL = t.window.location.href;
    fit.click();
    const offsetB = 386 * (3 / (t.window.innerWidth - 386));
    assert.deepEqual(Array.from(t.fits[0]), [2 - offsetB, 1, 5, 3], 'fit alternative B with the native sidebar correction');
    t.routing().highlightedRoute = t.routing().routes[0];
    fit.click();
    const offsetA = 386 * (2 / (t.window.innerWidth - 386));
    assert.deepEqual(Array.from(t.fits[1]), [2 - offsetA, 1, 4, 3], 'read the selected route again on each click');
    assert.equal(t.routes.length, 0, 'fitting does not recalculate routes');
    assert.equal(t.data.requests.length, 0, 'fitting itself does not call GeoRSS');
    assert.equal(t.window.location.href, beforeURL);
    t.routing().locked = true;
    fit.click();
    assert.equal(t.fits.length, 2, 'ignore clicks during native route loading');
    t.routing().locked = false;
    t.routing().highlightedRoute = { latLngs: [{ lat: NaN, lng: 2 }] };
    fit.click();
    assert.equal(t.fits.length, 2, 'reject malformed geometry');
    t.routing().highlightedRoute = { latLngs: Array.from({ length: 100000 }, (_, i) => ({lat: i / 100000, lng: i / 100000 + 1})) };
    fit.click();
    assert.equal(t.fits.length, 3, 'large routes do not exceed spread argument limits');
    t.document.documentElement.dir = 'rtl';
    t.routing().highlightedRoute = t.routing().routes[0];
    fit.click();
    assert.deepEqual(Array.from(t.fits[3]), [2, 1, 4 + offsetA, 3], 'RTL reserves the sidebar on the right');
    t.document.documentElement.dir = 'ltr';
    const tall = [{lat:60,lng:2}, {lat:61,lng:2.1}];
    t.routing().highlightedRoute = {latLngs:tall};
    Object.assign(t.routing().from.latLng, tall[0]);
    Object.assign(t.routing().to.latLng, tall[1]);
    fit.click();
    const mercator = lat => Math.log(Math.tan(Math.PI/4 + lat*Math.PI/360))*180/Math.PI;
    const verticalOffset = 386 * (mercator(61) - mercator(60)) / t.window.innerHeight;
    assert.ok(Math.abs(t.fits[4][0] - (2 - verticalOffset)) < 1e-12, 'tall routes use native Mercator latitude span');
    const translations = t.document.createElement('script');
    translations.id = 'i18n-strings';
    translations.type = 'application/json';
    translations.textContent = '{"locale":"vi"}';
    t.document.body.append(translations);
    t.window.dispatchEvent(new t.window.Event('pageshow')); await t.settle();
    const localized = t.document.getElementById('waze-route-fit');
    localized.dispatchEvent(new t.window.FocusEvent('focusin', { bubbles: true })); await t.settle();
    assert.equal(t.document.querySelector('.waze-tooltip')?.textContent, 'Thu phóng vừa tuyến đường');
    localized.dispatchEvent(new t.window.KeyboardEvent('keydown', {key:'Escape', bubbles:true})); await t.settle();
    assert.equal(t.document.querySelector('.waze-tooltip'), null);
  } finally { t.close(); }
  t = await setup();
  try {
    const viewport = t.document.getElementById('map');
    const panel = t.document.querySelector('.wm-cards');
    let mapRect = {left:70, top:30, right:970, bottom:630, width:900, height:600};
    let panelRect = {left:0, top:30, right:290, bottom:630, width:290, height:600};
    let reads = 0;
    viewport.getBoundingClientRect = () => { reads++; return mapRect; };
    panel.getBoundingClientRect = () => { reads++; return panelRect; };
    t.map.getViewportElement = () => viewport;
    await t.settle();
    assert.equal(reads, 0, 'layout is measured on click, not during mounting');
    const fit = () => t.document.getElementById('waze-route-fit').click();
    fit();
    assert.deepEqual(Array.from(t.fits[0]), [2 - 220*(3/680), 1, 5, 3], 'reserve only the 220px intersection, not the whole panel width');
    panelRect = {left:0, top:30, right:370, bottom:630, width:370, height:600};
    fit();
    assert.deepEqual(Array.from(t.fits[1]), [2 - 300*(3/600), 1, 5, 3], 'remeasure a resized panel');
    panelRect = {left:750, top:30, right:970, bottom:630, width:220, height:600};
    fit();
    assert.deepEqual(Array.from(t.fits[2]), [2, 1, 5 + 220*(3/680), 3], 'use physical panel position, independent of document direction');
    mapRect = {left:290, top:30, right:970, bottom:630, width:680, height:600};
    panelRect = {left:0, top:30, right:290, bottom:630, width:290, height:600};
    fit();
    assert.deepEqual(Array.from(t.fits[3]), [2, 1, 5, 3], 'a map already resized beside the panel needs no extra compensation');
    mapRect = {left:70, top:30, right:970, bottom:630, width:900, height:600};
    panelRect = {left:70, top:480, right:970, bottom:630, width:900, height:150};
    fit();
    assert.ok(t.fits[4][1] < 1, 'bottom panel reserves vertical space in Mercator coordinates');
    assert.equal(t.fits[4][3], 3);
    panel.style.visibility = 'hidden';
    fit();
    assert.deepEqual(Array.from(t.fits[5]), [2, 1, 5, 3], 'a hidden panel adds no compensation');
  } finally { t.close(); }
  t = await setup(false);
  try { assert.equal(t.document.getElementById('waze-route-fit'), null, 'hide fit when no route is available'); }
  finally { t.close(); }
  t = await setup(true, true, 'true');
  try {
    t.state().due.route = Infinity;
    await t.advance(60000);
    assert.equal(t.data.requests.length, 1);
    assert.equal(t.routes.length, 0);
    assert.equal(t.state().busy, true);
    const fitButton = () => t.document.getElementById('waze-route-fit');
    assert.equal(fitButton().hasAttribute('disabled'), false, 'GeoRSS-only refresh must not disable route fitting');
    fitButton().click();
    assert.equal(t.fits.length, 1, 'route fitting works while GeoRSS is still pending');
    assert.equal(t.data.requests[0].config.signal.aborted, false);
    t.data.requests[0].complete(); await t.settle();
    t.button().click(); await t.settle();
    assert.equal(fitButton().hasAttribute('disabled'), true, 'route calculation still disables the button');
    t.routes[0].complete(); await t.tickRoute();
    assert.equal(t.state().busy, true, 'tile and traffic jobs are still pending');
    assert.equal(fitButton().hasAttribute('disabled'), false, 'finishing the route re-enables fitting before tile/traffic completion');
    const beforeFits = t.fits.length;
    fitButton().click();
    assert.equal(t.fits.length, beforeFits + 1);
    assert.equal(t.routes.length, 1, 'fitting does not start another route request');
    t.data.requests[1].complete(); t.layer.events.emit('loadend'); await t.settle();
  } finally { t.close(); }
  console.log('PASS: manual/automatic refresh, GeoRSS zoom threshold, route fitting during traffic/tile loads, selected geometry, tooltips, loading guards, native request deduplication, saved state and lifecycle cleanup.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
