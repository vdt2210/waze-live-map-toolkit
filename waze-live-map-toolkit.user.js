// ==UserScript==
// @name           Waze Live Map Toolkit
// @namespace      https://greasyfork.org/en/users/1603731-vdt2210
// @version        1.4.0
// @author         vdt2210
// @description    Refresh the map and live traffic, zoom to level 19, and customize vehicle and route preferences on Waze Live Map.
// @description:vi Làm mới bản đồ và giao thông, thu phóng đến mức 19, tùy chỉnh phương tiện và tuyến đường trên Waze Live Map.
// @include        /^https:\/\/(www|beta)\.waze\.com\/.*live-map.*$/
// @license         MIT
// @grant          none
// @noframes
// @run-at         document-start
// ==/UserScript==

(() => {
  'use strict';

  // Waze restores this before creating its map (native zoom range: 3–17).
  // Normalize only on page entry; extended zoom remains available afterwards.
  try {
    const key = 'livemapMapPosition';
    const saved = window.localStorage.getItem(key);
    if (saved) {
      const position = JSON.parse(saved);
      if (
        position &&
        !Array.isArray(position) &&
        Number.isFinite(position.lat) &&
        Number.isFinite(position.lon) &&
        Number.isFinite(position.zoom)
      ) {
        const zoom = Math.max(3, Math.min(17, position.zoom));
        if (zoom !== position.zoom) {
          window.localStorage.setItem(key, JSON.stringify({ ...position, zoom }));
        }
      }
    }
  } catch {
    // Invalid or inaccessible storage must not prevent the toolkit from loading.
  }
})();

(function initializeToolkit() {
  'use strict';

  // Storage normalization runs early; UI integration needs a parsed document.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeToolkit, { once: true });
    return;
  }

  const I18N = {
    en: {
      vehicles: { PRIVATE: 'Car', MOTORCYCLE: 'Motorcycle', TAXI: 'Taxi' },
      refreshRoute: 'Refresh route',
      fitRoute: 'Fit route to map',
      refreshMap: 'Refresh map',
      autoRefreshOn: 'Turn off auto refresh',
      autoRefreshOff: 'Refresh automatically',
      zoomLevel: 'Zoom level',
      avoid: 'Avoid',
      tolls: 'Tolls',
      ferries: 'Ferries',
      freeways: 'Freeways',
      difficult: 'Difficult turns',
      unpaved: 'Unpaved roads',
      allow: 'Allow',
      avoid_long: 'Avoid long ones',
      avoid_all: "Don't allow",
      averageSpeed: 'Average speed',
      traffic: 'Traffic',
      trafficLevels: {
        light: 'Light traffic',
        moderate: 'Moderate traffic',
        heavy: 'Heavy traffic',
        bumperToBumper: 'Bumper to bumper traffic',
      },
    },
    vi: {
      vehicles: { PRIVATE: 'Ô tô', MOTORCYCLE: 'Xe máy', TAXI: 'Taxi' },
      refreshRoute: 'Làm mới tuyến đường',
      fitRoute: 'Thu phóng vừa tuyến đường',
      refreshMap: 'Làm mới bản đồ',
      autoRefreshOn: 'Tắt tự làm mới',
      autoRefreshOff: 'Bật tự làm mới',
      zoomLevel: 'Mức thu phóng',
      avoid: 'Tránh',
      tolls: 'Thu phí',
      ferries: 'Phà',
      freeways: 'Cao tốc',
      difficult: 'Rẽ khó',
      unpaved: 'Đường chưa trải nhựa',
      allow: 'Cho phép',
      avoid_long: 'Tránh đoạn dài',
      avoid_all: 'Không cho phép',
      averageSpeed: 'Tốc độ trung bình',
      traffic: 'Kẹt xe',
      trafficLevels: {
        light: 'Kẹt xe nhẹ',
        moderate: 'Kẹt xe vừa',
        heavy: 'Kẹt xe nặng',
        bumperToBumper: 'Kẹt xe nghiêm trọng',
      },
    },
  };
  const ID = 'waze-vehicle-icons';
  const AVOID_ID = 'waze-route-avoids';
  const REFRESH_ID = 'waze-route-refresh';
  const FIT_ROUTE_ID = 'waze-route-fit';
  const CLEAR_ID = 'waze-route-clear';
  const MAP_REFRESH_ID = 'waze-map-refresh';
  const AUTO_REFRESH_ID = 'waze-map-auto-refresh';
  const AUTO_REFRESH_KEY = 'wlmtAutoRefresh';
  const AUTO_REFRESH_MS = 60000;
  const MIN_GEORSS_ZOOM = 10;
  const ZOOM_VALUE_ID = 'waze-map-zoom-value';
  const MAX_MAP_ZOOM = 19;
  const STYLE_ID = `${ID}-style`;
  const PARAM = 'rp_vehicleType';
  const vehicles = [
    { type: 'PRIVATE', icon: 'car' },
    { type: 'MOTORCYCLE', icon: 'motorcycle' },
    { type: 'TAXI', icon: 'taxi' },
  ];
  let locale = document.documentElement.lang || 'en';
  let liveTranslations = {};
  let translationText;
  const liveKeys = {
    averageSpeed: ['livemap.alerts.jam.average_speed'],
    traffic: ['livemap.alerts.jam.default'],
    'trafficLevels.light': ['livemap.alerts.jam.jam_light_traffic'],
    'trafficLevels.moderate': ['livemap.alerts.jam.jam_moderate_traffic'],
    'trafficLevels.heavy': ['livemap.alerts.jam.jam_heavy_traffic'],
    'trafficLevels.bumperToBumper': ['livemap.alerts.jam.jam_standstill_traffic'],
    tolls: [
      'livemap.route.badges.toll',
      'livemap.route_list.badges.toll',
      'livemap.route.type.$$Toll',
    ],
  };
  function readTranslations() {
    const text = document.getElementById('i18n-strings')?.textContent || '{}';
    if (text === translationText) return;
    translationText = text;
    try {
      const data = JSON.parse(text);
      liveTranslations = data.translations || {};
      locale = data.locale || document.documentElement.lang || 'en';
    } catch (error) {
      liveTranslations = {};
      console.warn('[Waze Live Map Toolkit] Cannot read translations', error);
    }
  }
  readTranslations();
  const normalizeLocale = (value) => value.toLowerCase().replace(/_/g, '-');
  const lookup = (object, key) => key.split('.').reduce((value, part) => value?.[part], object);
  const usable = (value) => typeof value === 'string' && value.trim().length > 0;
  function t(key) {
    for (const path of liveKeys[key] || []) {
      const value = lookup(liveTranslations, path);
      if (usable(value)) return value;
    }
    const language = normalizeLocale(locale);
    const locales = [...new Set([language, language.split('-')[0], 'en'])];
    for (const candidate of locales) {
      const dictionary =
        I18N[candidate] ||
        Object.entries(I18N).find(([name]) => normalizeLocale(name) === candidate)?.[1];
      const value = lookup(dictionary, key);
      if (usable(value)) return value;
    }
    return key;
  }
  let requestSequence = 0;
  let activeRequest = null;
  let failed = false;
  let unpavedControl = null;
  let refreshControl = null;
  let vehicleControl = null;
  let clearControl = null;
  let clearingRoute = false;

  function hasDirections() {
    return Boolean(document.querySelector('.wm-cards.is-destination.with-routing'));
  }

  async function waitForNative(check) {
    for (let frame = 0; frame < 60; frame++) {
      const result = check();
      if (result) return result;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    throw new Error('Waze search controls did not update');
  }

  async function clearRoute() {
    if (clearingRoute || !hasDirections()) return;
    clearingRoute = true;
    ++requestSequence;
    const cancel = activeRequest?.cancel;
    activeRequest = null;
    failed = false;
    scheduleMount(false);
    try {
      try {
        if (typeof cancel === 'function') cancel();
      } catch (error) {
        console.warn('[Waze Live Map Toolkit] Cannot cancel route request', error);
      }
      // Waze owns endpoint, URL, marker and route updates through its controls.
      for (const endpoint of ['origin', 'destination']) {
        const selector = `.wz-search-container.is-${endpoint} .wm-search`;
        const search = document.querySelector(selector);
        if (!search) throw new Error('Waze search control is unavailable');
        search.querySelector('.wm-search__selected')?.click();
        const clear = await waitForNative(() =>
          document.querySelector(`${selector} .wm-search__clear-icon[role="button"]`)
        );
        clear.click();
        const param = endpoint === 'origin' ? 'from' : 'to';
        await waitForNative(() => !new URL(location.href).searchParams.has(param));
      }
      document.querySelector('.wz-search-container.is-destination .wm-search__input')?.blur();
    } catch (error) {
      console.warn('[Waze Live Map Toolkit] Cannot clear directions', error);
    } finally {
      clearingRoute = false;
      scheduleMount();
    }
  }

  function samePoint(a, b) {
    return a && b && a.lat === b.lat && a.lng === b.lng;
  }

  function routeBridge() {
    const title = document.querySelector('.wm-routing__title');
    if (!title) return null;
    const key = Object.keys(title).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key && title[key];
    if (!fiber) return null;
    // A DOM fiber can refer to the previous render. Resolve the committed tree.
    let root = fiber;
    while (root.return) root = root.return;
    if (root.stateNode?.current) {
      const stack = [root.stateNode.current];
      let count = 0;
      let current = null;
      while (stack.length && count++ < 20000) {
        const node = stack.pop();
        if (node.stateNode === title) {
          current = node;
          break;
        }
        if (node.sibling) stack.push(node.sibling);
        if (node.child) stack.push(node.child);
      }
      if (!current) return null;
      fiber = current;
    }
    for (; fiber; fiber = fiber.return) {
      const routing = fiber.memoizedProps?.value;
      if (!routing?.from?.latLng || !routing?.to?.latLng) continue;
      const last = fiber.updateQueue?.lastEffect;
      let effect = last?.next;
      if (!effect) continue;
      const seen = new Set();
      while (effect && !seen.has(effect)) {
        seen.add(effect);
        const deps = effect.deps;
        // Waze's native route effect depends on origin, destination, time, reverse.
        if (
          deps?.length === 4 &&
          effect.tag & 8 &&
          samePoint(deps[0], routing.from.latLng) &&
          samePoint(deps[1], routing.to.latLng) &&
          deps[2] === (routing.at || 'now') &&
          deps[3] === routing.reverse &&
          typeof effect.create === 'function'
        ) {
          return { routing, effect };
        }
        effect = effect.next;
      }
    }
    return null;
  }

  function selectedType() {
    const type = new URL(location.href).searchParams.get(PARAM);
    return vehicles.some((vehicle) => vehicle.type === type) ? type : 'PRIVATE';
  }

  function selectVehicle(type) {
    if (!vehicles.some((vehicle) => vehicle.type === type)) return;
    return updateRoute((url) => {
      url.searchParams.delete('vehicle_type');
      url.searchParams.delete('vehicleType');
      url.searchParams.set(PARAM, type);
    });
  }

  const OPTION_PARAM = 'rp_options';
  const avoidFlags = [
    'AVOID_TOLL_ROADS',
    'AVOID_FERRIES',
    'AVOID_PRIMARIES',
    'AVOID_DANGEROUS_TURNS',
  ];
  const optionDefaults = {
    AVOID_TOLL_ROADS: false,
    AVOID_FERRIES: false,
    AVOID_PRIMARIES: false,
    AVOID_DANGEROUS_TURNS: true,
    AVOID_TRAILS: true,
    AVOID_LONG_TRAILS: false,
  };
  function routeOptions(url = new URL(location.href)) {
    return url.searchParams
      .getAll(OPTION_PARAM)
      .flatMap((value) => value.split(','))
      .filter(Boolean);
  }

  function selectedAvoids(url = new URL(location.href)) {
    const flags = { ...optionDefaults };
    let explicitTrails = false;
    for (const token of routeOptions(url)) {
      const match = /^(AVOID_[A-Z_]+):([tf])$/.exec(token);
      if (match && Object.hasOwn(flags, match[1])) flags[match[1]] = match[2] === 't';
      if (match?.[1] === 'AVOID_TRAILS') explicitTrails = true;
    }
    if (flags.AVOID_LONG_TRAILS && !explicitTrails) flags.AVOID_TRAILS = false;
    return {
      ...flags,
      unpaved: flags.AVOID_TRAILS ? 'avoid_all' : flags.AVOID_LONG_TRAILS ? 'avoid_long' : 'allow',
    };
  }

  function selectAvoid(name, value) {
    if (!avoidFlags.includes(name) && name !== 'unpaved') return;
    if (
      name === 'unpaved'
        ? !['allow', 'avoid_long', 'avoid_all'].includes(value)
        : typeof value !== 'boolean'
    )
      return;
    return updateRoute((url) => {
      // Waze avoids all unpaved roads when AVOID_TRAILS is absent.
      // Send AVOID_TRAILS:f to allow them; omit flags that match their defaults.
      const { unpaved, ...changes } = selectedAvoids(url);
      if (name === 'unpaved') {
        changes.AVOID_TRAILS = value === 'avoid_all';
        changes.AVOID_LONG_TRAILS = value === 'avoid_long';
      } else changes[name] = value;
      const tokens = routeOptions(url).filter(
        (token) => !Object.hasOwn(changes, token.split(':')[0])
      );
      for (const [flag, enabled] of Object.entries(changes)) {
        if (enabled !== optionDefaults[flag]) tokens.push(`${flag}:${enabled ? 't' : 'f'}`);
      }
      url.searchParams.delete(OPTION_PARAM);
      if (tokens.length) url.searchParams.set(OPTION_PARAM, tokens.join(','));
    });
  }

  async function updateRoute(change, force = false) {
    if (clearingRoute) return null;
    const url = new URL(location.href);
    const oldURL = url.href;
    change(url);
    if (url.href === oldURL && !failed && !force) return true;
    const requestId = ++requestSequence;
    // Keep our own reference: React may replace the effect between rapid clicks.
    const previousCancel = activeRequest?.cancel;
    activeRequest = null;
    failed = false;
    let started = false;
    try {
      // If native cleanup fails, do not start a competing native request.
      if (typeof previousCancel === 'function') previousCancel();
      const bridge = routeBridge();
      const hasRoute = url.searchParams.has('from') && url.searchParams.has('to');
      if (hasRoute && !bridge) {
        failed = true;
        return false;
      }
      history.replaceState(history.state, '', url.href);
      if (!bridge) return null;
      // Reuse Waze's request, response parsing, loading state and map rendering.
      // Its existing cleanup cancels the old request, including on unmount.
      const holder = bridge.effect.inst || bridge.effect;
      if (typeof holder.destroy === 'function' && holder.destroy !== previousCancel)
        holder.destroy();
      const before = bridge.routing.routes;
      started = true;
      const cancel = bridge.effect.create();
      holder.destroy = cancel;
      activeRequest = { id: requestId, cancel };
      scheduleMount(false);
      // Let Waze own the network timeout. A slow request is not a script error.
      while (requestId === requestSequence) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        // Superseded requests must not mark a newer request failed.
        if (requestId !== requestSequence) return null;
        const current = routeBridge()?.routing;
        // Waze cleans up its request when the panel unmounts or endpoints change.
        if (
          !current ||
          !samePoint(current.from?.latLng, bridge.routing.from?.latLng) ||
          !samePoint(current.to?.latLng, bridge.routing.to?.latLng)
        )
          return null;
        if (current.error) throw new Error('Waze could not calculate this route');
        if (!current.locked && Array.isArray(current.routes) && current.routes !== before) {
          return true;
        }
      }
      return null;
    } catch (error) {
      if (requestId !== requestSequence) return null;
      failed = true;
      // Keep the chosen URL on request errors so clicking the same icon retries.
      if (!started) history.replaceState(history.state, '', oldURL);
      console.warn('[Waze Live Map Toolkit]', error);
      return false;
    } finally {
      if (requestId === requestSequence) {
        if (activeRequest?.id === requestId) activeRequest = null;
        scheduleMount(started);
      }
    }
  }

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${CLEAR_ID}-host {
        grid-column: 3; grid-row: 1; align-self: center; justify-self: center;
        display: flex; align-items: center; justify-content: center; width: 24px; height: 24px;
      }
      #${CLEAR_ID} { flex: none; }
      .wz-desktop-controls[data-wlmt-map-controls] {
        bottom: calc(var(--wlmt-controls-bottom) + var(--wlmt-zoom-extra-height, 15px));
      }
      #${MAP_REFRESH_ID}-host { display: flex; flex-direction: column; gap: 10px; }
      #${ZOOM_VALUE_ID} {
        display: block; box-sizing: border-box; width: 100%; padding: 0;
        text-align: center; font: 600 12px/1.2 Arial, sans-serif;
        font-variant-numeric: tabular-nums; background: #fff; color: #202124;
      }
      .wm-routes__header:has(> #${REFRESH_ID}-host) { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      #${REFRESH_ID} .w-icon { display: inline-block; font-size: 20px; }
      #${REFRESH_ID}-host { display: flex; align-items: center; gap: 8px; }
      .wm-routing__scrollable:has(> .wm-routing-status:not(.wm-routing-status--mobile)) > .wm-routes { display: none; }
      .wlmt-route-badges { display: flex; flex-wrap: wrap; margin-top: 6px; }
      .wm-routes-item-desktop__footer:has(> .wlmt-average-speed) { flex-wrap: wrap; }
      .wlmt-average-speed { display: block; flex-basis: 100%; width: 100%; }
      .wlmt-route-badges .wm-routing-badges__item { white-space: normal; overflow-wrap: anywhere; max-width: 100%; padding: 2px 6px; }
      .wlmt-route-badges .wlmt-traffic { --wlmt-traffic-color: #ffc400; }
      .wlmt-route-badges .wlmt-traffic--light { --wlmt-traffic-color: #ffc400; }
      .wlmt-route-badges .wlmt-traffic--moderate { --wlmt-traffic-color: #ffa600; }
      .wlmt-route-badges .wlmt-traffic--heavy { --wlmt-traffic-color: #ff5252; }
      .wlmt-route-badges .wlmt-traffic--bumperToBumper { --wlmt-traffic-color: #ff5252; }
      .wlmt-route-badges .wlmt-traffic-dot {
        display: inline-block; width: 8px; height: 8px; border-radius: 50%;
        margin-inline-end: 6px; background-color: var(--wlmt-traffic-color);
        vertical-align: middle;
      }
      #${ID} {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-evenly;
        gap: 12px; padding: 0 20px 16px; flex: 0 0 auto;
        box-sizing: border-box; width: 100%; background: #fff; color: #202124;
      }
      #${ID} wz-button { min-width: 48px; }
      #${ID} wz-button[data-selected="true"][disabled] {
        --wz-button-disabled-background-color: var(--primary, #0099ff);
        --wz-button-disabled-color: var(--on_primary, #fff);
        --wz-button-cursor: default;
      }
      #${ID} .w-icon { font-size: 24px; line-height: 1; }
      #${AVOID_ID} {
        box-sizing: border-box; width: 100%; padding: 0 20px 16px; flex: 0 0 auto;
        color: var(--content_default, #202124); background: #fff;
        font-family: inherit; font-size: 14px; line-height: 24px;
      }
      #${AVOID_ID} fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
      #${AVOID_ID} summary { cursor: pointer; }
      #${AVOID_ID}[open] summary { margin-bottom: 8px; }
      #${AVOID_ID} .wlmt-avoid-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; margin-bottom: 8px; }
      #${AVOID_ID} label { display: flex; align-items: center; gap: 8px; margin: 0; cursor: pointer; }
      #${AVOID_ID} wz-checkbox { --wz-checkbox-margin: 8px; min-width: 0; }
      #${AVOID_ID} .wlmt-unpaved { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      #${AVOID_ID} button { font: inherit; color: var(--primary, #0099ff); background: transparent; border: 0; padding: 8px 0 0; cursor: pointer; }
      #${AVOID_ID} .wlmt-unpaved .wz-react-dropdown__head { padding: 0; color: var(--content_default, #202124); font: inherit; text-align: start; }
      #${AVOID_ID} .wz-react-dropdown__head:focus-visible { outline: 2px solid var(--primary, #0099ff); outline-offset: 3px; border-radius: 3px; }
      .wlmt-avoid-menu { box-sizing: border-box; max-width: calc(100vw - 16px); color: var(--content_default, #202124); }
      .wlmt-avoid-menu .wz-react-dropdown__list { min-width: min(240px, calc(100vw - 16px)); font-size: inherit; }
      .wlmt-avoid-menu .wz-react-dropdown__option { font-size: inherit; outline: none; }
      .wlmt-avoid-menu .wz-react-dropdown__option:focus { background-color: rgba(0, 0, 0, .04); }
      #${AVOID_ID} [hidden] { display: none; }
      .wz-search-suggestions:not(:empty) ~ #${AVOID_ID} { display: none; }
    `;
    (document.head || document.documentElement).append(style);
  }

  function createUnpavedDropdown() {
    const element = document.createElement('div');
    element.className = 'wz-react-dropdown';
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'wz-react-dropdown__head is-default';
    head.dataset.avoid = 'unpaved';
    head.id = `${AVOID_ID}-unpaved-value`;
    head.setAttribute('data-expanded', 'false');
    const menu = document.createElement('div');
    menu.className = 'wz-react-dropdown__list-container wlmt-avoid-menu';
    const list = document.createElement('div');
    list.className = 'wz-react-dropdown__list';
    list.id = `${AVOID_ID}-unpaved-menu`;
    menu.append(list);
    const options = ['allow', 'avoid_long', 'avoid_all'].map((value) => {
      const option = document.createElement('div');
      option.className = 'wz-react-dropdown__option';
      option.tabIndex = -1;
      option.dataset.i18n = value;
      option.dataset.value = value;
      const choose = () => {
        close(true);
        if (value !== selectedAvoids().unpaved) selectAvoid('unpaved', value);
      };
      option.addEventListener('click', choose);
      option.addEventListener('keydown', (event) => {
        if (['Enter', ' '].includes(event.key)) {
          event.preventDefault();
          choose();
        }
      });
      list.append(option);
      return option;
    });
    function close(focus = false) {
      menu.remove();
      head.setAttribute('data-expanded', 'false');
      head.classList.remove('is-active');
      if (focus) head.focus();
    }
    function open(last = false) {
      if (!element.isConnected) return;
      const typography = getComputedStyle(head);
      menu.style.fontFamily = typography.fontFamily;
      menu.style.fontSize = typography.fontSize;
      menu.style.fontWeight = typography.fontWeight;
      menu.style.lineHeight = typography.lineHeight;
      document.body.append(menu);
      const rect = head.getBoundingClientRect();
      menu.style.minWidth = `${Math.min(Math.max(240, rect.width), window.innerWidth - 16)}px`;
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
      const height = menu.offsetHeight;
      menu.style.top = `${rect.bottom + height + 16 <= window.innerHeight ? rect.bottom : Math.max(8, rect.top - height - 16)}px`;
      head.setAttribute('data-expanded', 'true');
      head.classList.add('is-active');
      (last
        ? options.at(-1)
        : options.find((option) => option.dataset.value === selectedAvoids().unpaved) || options[0]
      ).focus();
    }
    function outside(event) {
      if (!element.contains(event.target) && !menu.contains(event.target)) close();
    }
    function keydown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
      if (event.key === 'Tab') close();
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const current = options.indexOf(document.activeElement);
        const index =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? 2
              : (current + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
        options[index].focus();
      }
    }
    function viewport(event) {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) close();
    }
    head.addEventListener('click', () => (menu.isConnected ? close() : open()));
    head.addEventListener('keydown', (event) => {
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        open(event.key === 'ArrowUp');
      }
    });
    menu.addEventListener('keydown', keydown);
    document.addEventListener('click', outside);
    window.addEventListener('resize', viewport);
    window.addEventListener('scroll', viewport, true);
    element.append(head);
    return {
      element,
      close,
      update(value) {
        head.dataset.value = value;
        if (head.textContent !== t(value)) head.textContent = t(value);
        for (const option of options) {
          const text = t(option.dataset.i18n);
          if (option.textContent !== text) option.textContent = text;
          option.classList.toggle('is-selected', option.dataset.value === value);
        }
      },
      destroy() {
        close();
        document.removeEventListener('click', outside);
        window.removeEventListener('resize', viewport);
        window.removeEventListener('scroll', viewport, true);
      },
    };
  }

  function unmountAvoids() {
    unpavedControl?.destroy();
    unpavedControl = null;
    document.getElementById(AVOID_ID)?.remove();
  }

  function mountAvoids() {
    const suggestions = document.getElementById('search-suggestions');
    if (!suggestions || !customElements.get('wz-checkbox')) {
      unmountAvoids();
      return;
    }
    if (unpavedControl && !unpavedControl.element.isConnected) unmountAvoids();
    let panel = document.getElementById(AVOID_ID);
    if (!panel) {
      panel = document.createElement('details');
      panel.id = AVOID_ID;
      panel.addEventListener('toggle', () => {
        if (!panel.open) unpavedControl?.close();
      });
      const summary = document.createElement('summary');
      summary.dataset.i18n = 'avoid';
      panel.append(summary);
      const fieldset = document.createElement('fieldset');
      const grid = document.createElement('div');
      grid.className = 'wlmt-avoid-grid';
      for (const [index, key] of ['tolls', 'ferries', 'freeways', 'difficult'].entries()) {
        const input = document.createElement('wz-checkbox');
        input.dataset.avoid = avoidFlags[index];
        input.addEventListener('change', () => {
          if (input.checked !== selectedAvoids()[input.dataset.avoid])
            selectAvoid(input.dataset.avoid, input.checked);
        });
        const text = document.createElement('span');
        text.dataset.i18n = key;
        input.append(text);
        grid.append(input);
      }
      fieldset.append(grid);
      panel.append(fieldset);
      const label = document.createElement('div');
      label.className = 'wlmt-unpaved';
      const text = document.createElement('span');
      text.dataset.i18n = 'unpaved';
      text.id = `${AVOID_ID}-unpaved-label`;
      unpavedControl = createUnpavedDropdown();
      label.append(text, unpavedControl.element);
      panel.append(label);
    }
    if (suggestions.nextElementSibling !== panel) suggestions.after(panel);
    if (panel.matches('.wz-search-suggestions:not(:empty) ~ #' + AVOID_ID)) {
      unpavedControl?.close();
    }
    for (const node of panel.querySelectorAll('[data-i18n]')) {
      const text = t(node.dataset.i18n);
      if (node.textContent !== text) node.textContent = text;
    }
    const selected = selectedAvoids();
    for (const input of panel.querySelectorAll('wz-checkbox')) {
      if (input.checked !== selected[input.dataset.avoid])
        input.checked = selected[input.dataset.avoid];
    }
    unpavedControl.update(selected.unpaved);
  }

  // Read the committed component's route, never pair cards by their list index.
  function cardRoute(card, committedTrees) {
    const key = Object.keys(card).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key && card[key];
    if (!fiber) return null;
    let root = fiber;
    while (root.return) root = root.return;
    if (root.stateNode?.current) {
      const currentRoot = root.stateNode.current;
      let nodes = committedTrees.get(currentRoot);
      if (!nodes) {
        nodes = new Map();
        const stack = [currentRoot];
        let count = 0;
        while (stack.length && count++ < 20000) {
          const node = stack.pop();
          if (node.stateNode instanceof HTMLElement) nodes.set(node.stateNode, node);
          if (node.sibling) stack.push(node.sibling);
          if (node.child) stack.push(node.child);
        }
        committedTrees.set(currentRoot, nodes);
      }
      fiber = nodes.get(card);
    }
    for (; fiber; fiber = fiber.return) {
      const route = fiber.memoizedProps?.route?.raw;
      if (route) return route;
      if (fiber.stateNode instanceof HTMLElement && fiber.stateNode !== card) break;
    }
    return null;
  }

  const tollFormatWarnings = new WeakMap();
  function routeChips(route) {
    const chips = [];
    if (!route) return chips;
    let number;
    try {
      number = new Intl.NumberFormat(normalizeLocale(locale));
    } catch {
      number = new Intl.NumberFormat('en');
    }
    const price = route.tollPriceInfo;
    if (
      route.isToll === true &&
      typeof price?.tollPrice === 'number' &&
      Number.isFinite(price.tollPrice) &&
      price.tollPrice >= 0 &&
      typeof price.tollPriceCurrencyCode === 'string' &&
      /^[A-Z]{3}$/.test(price.tollPriceCurrencyCode)
    ) {
      try {
        const formatted = new Intl.NumberFormat(number.resolvedOptions().locale, {
          style: 'currency',
          currency: price.tollPriceCurrencyCode,
          currencyDisplay: 'symbol',
        }).format(price.tollPrice);
        tollFormatWarnings.delete(route);
        chips.push(['', `${t('tolls')}: ${formatted}`]);
      } catch (error) {
        const signature = JSON.stringify([locale, price.tollPrice, price.tollPriceCurrencyCode]);
        if (tollFormatWarnings.get(route) !== signature) {
          tollFormatWarnings.set(route, signature);
          console.warn('[Waze Live Map Toolkit] Cannot format toll price', error);
        }
      }
    }
    const attributes = route.routeAttr;
    for (const [attribute, key] of [
      ['FERRY', 'ferries'],
      ['UNPAVED', 'unpaved'],
    ]) {
      if (
        (Array.isArray(attributes) && attributes.includes(attribute)) ||
        (attributes instanceof Set && attributes.has(attribute))
      ) {
        chips.push(['', t(key)]);
      }
    }
    if (Array.isArray(route.jams) && route.jams.length) {
      const jams = [
        ...new Map(
          route.jams
            .filter((jam) => jam && typeof jam === 'object')
            .map((jam) => [jam.id ?? jam, jam])
        ).values(),
      ];
      const levels = ['moderate', 'heavy', 'bumperToBumper'];
      // Observed user-drive statuses; do not extrapolate other severity values.
      // Other severities remain generic; no road closure is inferred.
      const counts = new Map();
      for (const jam of jams) {
        const level = Number.isInteger(jam.severity) ? levels[jam.severity] : undefined;
        const key = level || 'unknown';
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      for (const level of [...levels, 'unknown']) {
        const count = counts.get(level);
        if (!count) continue;
        const label = level === 'unknown' ? t('traffic') : t(`trafficLevels.${level}`);
        chips.push([`wlmt-traffic wlmt-traffic--${level}`, `${label} ×${number.format(count)}`]);
      }
    }
    return chips;
  }

  function mountAverageSpeed(footer, route) {
    const previous = footer.querySelector('.wlmt-average-speed');
    if (
      !route ||
      !Number.isFinite(route.meters) ||
      route.meters < 0 ||
      !Number.isFinite(route.seconds) ||
      route.seconds <= 0
    ) {
      previous?.remove();
      return;
    }
    const speed = (route.meters / route.seconds) * (route.isImperial ? 3600 / 1609.344 : 3.6);
    if (!Number.isFinite(speed)) {
      previous?.remove();
      return;
    }
    let formatter;
    try {
      formatter = new Intl.NumberFormat(normalizeLocale(locale), { maximumFractionDigits: 1 });
    } catch {
      formatter = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
    }
    const text = `${t('averageSpeed')}: ${formatter.format(speed)} ${route.isImperial ? 'mph' : 'km/h'}`;
    if (previous?.textContent === text && footer.lastChild === previous) return;
    const node = previous || document.createElement('span');
    node.className = 'wlmt-average-speed';
    if (node.textContent !== text) node.textContent = text;
    footer.append(node);
  }

  function mountRouteChips() {
    // Share each committed root lookup across cards, only for this mount.
    const committedTrees = new Map();
    for (const card of document.querySelectorAll('.wm-routes-item-desktop')) {
      const details = card.querySelector('.wm-routes-item-desktop__details');
      const footer = details?.querySelector('.wm-routes-item-desktop__footer');
      const previous = details?.querySelector('.wlmt-route-badges');
      const route = cardRoute(card, committedTrees);
      if (footer) mountAverageSpeed(footer, route);
      const chips = routeChips(route);
      if (!footer || !chips.length) {
        previous?.remove();
        continue;
      }
      const signature = JSON.stringify(chips);
      if (previous?.dataset.signature === signature && footer.nextElementSibling === previous)
        continue;
      const list = document.createElement('ul');
      list.className = 'wm-routing-badges wlmt-route-badges';
      list.dataset.signature = signature;
      for (const [kind, text] of chips) {
        const chip = document.createElement('li');
        chip.className = ['wm-routing-badges__item', kind].filter(Boolean).join(' ');
        if (kind.startsWith('wlmt-traffic ')) {
          const dot = document.createElement('span');
          dot.className = 'wlmt-traffic-dot';
          chip.append(dot);
        }
        chip.append(document.createTextNode(text));
        list.append(chip);
      }
      previous?.remove();
      footer.after(list);
    }
  }

  let tooltipRuntime = null;
  let wazeRequire = null;
  let tooltipModuleCount = -1;
  let tooltipModules = null;
  let tooltipWarning = false;

  function nativeWebpackRequire() {
    // Capture only Waze's existing runtime; no modules or chunks are downloaded.
    if (!wazeRequire) {
      const chunks = window.webpackChunklivemap;
      if (!Array.isArray(chunks)) return null;
      const token = `wlmt-runtime-${Date.now()}`;
      chunks.push([
        [token],
        {},
        (require) => {
          wazeRequire = require;
        },
      ]);
    }
    return wazeRequire?.m ? wazeRequire : null;
  }

  function nativeTooltipRuntime() {
    if (tooltipRuntime) return tooltipRuntime;
    let Tooltip = null;
    // Map controls exist even when no route is selected.
    const anchors = document.querySelectorAll(
      '[data-hook="SAVE_TO_APP_BUTTON"], .wz-map-control-container .wz-control-button'
    );
    for (const anchor of anchors) {
      const fiberKey = Object.keys(anchor).find((key) => key.startsWith('__reactFiber$'));
      let fiber = fiberKey && anchor[fiberKey];
      for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
        const props = fiber.memoizedProps;
        const child = props?.children?.props;
        if (
          typeof fiber.type === 'function' &&
          typeof props?.text === 'string' &&
          ((child?.['data-hook'] === 'SAVE_TO_APP_BUTTON' && props.placement === 'top') ||
            (child?.className?.split(' ').includes('wz-control-button') &&
              props.placement === 'left'))
        ) {
          Tooltip = fiber.type;
          break;
        }
      }
      if (Tooltip) break;
    }
    if (!Tooltip) return null;
    try {
      const require = nativeWebpackRequire();
      if (!require) return null;
      const factories = Object.entries(require.m);
      if (tooltipModuleCount !== factories.length) {
        tooltipModuleCount = factories.length;
        tooltipModules = null;
        let React = null;
        let renderer = null;
        for (const [id, factory] of factories) {
          const source = Function.prototype.toString.call(factory);
          // Inspect only factories advertising the required APIs, then validate.
          if (!React && /\.createElement\s*=/.test(source) && /\.useState\s*=/.test(source)) {
            const candidate = require(id);
            if (
              typeof candidate.createElement === 'function' &&
              typeof candidate.useState === 'function'
            )
              React = candidate;
          }
          if (!renderer && /\.createRoot\s*=/.test(source) && /\.hydrateRoot\s*=/.test(source)) {
            const candidate = require(id);
            if (typeof candidate.createRoot === 'function') renderer = candidate;
          }
          if (React && renderer) break;
        }
        if (React && renderer) tooltipModules = { React, createRoot: renderer.createRoot };
      }
      if (tooltipModules) tooltipRuntime = { ...tooltipModules, Tooltip };
    } catch (error) {
      if (!tooltipWarning) {
        tooltipWarning = true;
        console.warn('[Waze Live Map Toolkit] Cannot access Waze tooltip', error);
      }
    }
    return tooltipRuntime;
  }

  function unmountRefresh() {
    if (!refreshControl) return;
    refreshControl.root.unmount();
    refreshControl.host.remove();
    refreshControl = null;
  }

  function fitSelectedRoute() {
    const routing = routeBridge()?.routing;
    const map = mapControl?.map;
    if (
      !map ||
      typeof map.zoomToExtent !== 'function' ||
      activeRequest ||
      clearingRoute ||
      routing?.locked
    )
      return;
    const points = routing?.highlightedRoute?.latLngs;
    if (!Array.isArray(points) || !points.length) return;
    let minLng = Infinity,
      minLat = Infinity,
      maxLng = -Infinity,
      maxLat = -Infinity;
    for (const geometry of [points, [routing.from?.latLng, routing.to?.latLng].filter(Boolean)]) {
      for (const point of geometry) {
        if (!Number.isFinite(point?.lng) || !Number.isFinite(point?.lat)) return;
        minLng = Math.min(minLng, point.lng);
        minLat = Math.min(minLat, point.lat);
        maxLng = Math.max(maxLng, point.lng);
        maxLat = Math.max(maxLat, point.lat);
      }
    }
    // Read layout only on click. Reserve only the panel area covering the map.
    const viewport = map.getViewportElement?.() || mapControl.ol?.div;
    const rect = viewport?.getBoundingClientRect();
    const panel = document.querySelector('.wm-cards.is-destination.with-routing');
    if (rect?.width > 0 && rect.height > 0) {
      let free = {
        left: Math.max(0, rect.left),
        top: Math.max(0, rect.top),
        right: Math.min(window.innerWidth, rect.right),
        bottom: Math.min(window.innerHeight, rect.bottom),
      };
      const panelRect = panel?.getBoundingClientRect();
      if (
        panelRect?.width > 0 &&
        panelRect.height > 0 &&
        getComputedStyle(panel).visibility !== 'hidden'
      ) {
        const overlap = {
          left: Math.max(free.left, panelRect.left),
          top: Math.max(free.top, panelRect.top),
          right: Math.min(free.right, panelRect.right),
          bottom: Math.min(free.bottom, panelRect.bottom),
        };
        if (overlap.right > overlap.left && overlap.bottom > overlap.top) {
          const candidates = [
            { ...free, right: overlap.left },
            { ...free, left: overlap.right },
            { ...free, bottom: overlap.top },
            { ...free, top: overlap.bottom },
          ];
          const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
          free = candidates.reduce((best, r) => (area(r) > area(best) ? r : best));
        }
      }
      const width = free.right - free.left,
        height = free.bottom - free.top;
      if (width <= 0 || height <= 0) return;
      const projectLat = (lat) =>
        (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
      const unprojectLat = (y) =>
        ((2 * Math.atan(Math.exp((y * Math.PI) / 180)) - Math.PI / 2) * 180) / Math.PI;
      const minY = projectLat(minLat),
        maxY = projectLat(maxLat);
      const scale = Math.max((maxLng - minLng) / width, (maxY - minY) / height);
      if (!Number.isFinite(scale)) return;
      minLng -= (free.left - rect.left) * scale;
      maxLng += (rect.right - free.right) * scale;
      // Avoid projection roundoff when no vertical space is obscured.
      if (free.bottom < rect.bottom)
        minLat = unprojectLat(minY - (rect.bottom - free.bottom) * scale);
      if (free.top > rect.top) maxLat = unprojectLat(maxY + (free.top - rect.top) * scale);
    }
    map.zoomToExtent([minLng, minLat, maxLng, maxLat]);
  }

  function mountRefresh() {
    const title = document.querySelector(
      '.wm-routes__header.wm-routing__reducer .wm-routes__title'
    );
    if (!title) {
      unmountRefresh();
      return;
    }
    const runtime = nativeTooltipRuntime();
    if (!runtime) return;
    if (!refreshControl) {
      const host = document.createElement('div');
      host.id = `${REFRESH_ID}-host`;
      const root = runtime.createRoot(host);
      // Forward keyboard focus/Escape to the native hover trigger as well.
      const hover = (enter, event) => {
        const button = event.target.closest('wz-button');
        const trigger = button?.parentElement === host ? button : button?.parentElement;
        trigger?.dispatchEvent(
          new MouseEvent(enter ? 'mouseover' : 'mouseout', {
            bubbles: true,
            relatedTarget: enter ? null : document.body,
          })
        );
      };
      host.addEventListener('focusin', (event) => hover(true, event));
      host.addEventListener('focusout', (event) => hover(false, event));
      host.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') hover(false, event);
      });
      refreshControl = { host, root, signature: null };
    }
    const { host, root } = refreshControl;
    if (title.nextElementSibling !== host) title.after(host);
    const label = t('refreshRoute');
    const bridge = routeBridge();
    const busy = Boolean(activeRequest) || Boolean(bridge?.routing.locked);
    const disabled = busy || !bridge;
    const showFit = Boolean(bridge?.routing.highlightedRoute?.latLngs?.length);
    const fitDisabled =
      busy || clearingRoute || typeof mapControl?.map?.zoomToExtent !== 'function';
    const fitLabel = t('fitRoute');
    const signature = JSON.stringify([label, busy, disabled, showFit, fitDisabled, fitLabel]);
    if (refreshControl.signature === signature) return;
    refreshControl.signature = signature;
    const { React, Tooltip } = runtime;
    const button = React.createElement(
      'wz-button',
      {
        id: REFRESH_ID,
        type: 'button',
        color: 'secondary',
        size: 'sm',
        disabled,
        'data-busy': String(busy),
        onClick: () => {
          if (!disabled && !activeRequest) updateRoute(() => {}, true);
        },
      },
      React.createElement(busy ? 'span' : 'i', {
        className: busy ? 'wz-spinner' : 'w-icon w-icon-refresh',
      })
    );
    // Removing the native tooltip while busy also cleans up its portal/observers.
    const refresh = disabled
      ? button
      : React.createElement(Tooltip, { text: label, placement: 'top', delayMs: 400 }, button);
    const fitButton =
      showFit &&
      React.createElement(
        'wz-button',
        {
          id: FIT_ROUTE_ID,
          type: 'button',
          color: 'secondary',
          size: 'sm',
          disabled: fitDisabled,
          onClick: fitSelectedRoute,
        },
        React.createElement(
          'svg',
          {
            viewBox: '0 0 24 24',
            width: 20,
            height: 20,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          React.createElement('path', { d: 'M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5' })
        )
      );
    root.render(
      React.createElement(
        React.Fragment,
        null,
        refresh,
        showFit &&
          (fitDisabled
            ? fitButton
            : React.createElement(
                Tooltip,
                { text: fitLabel, placement: 'top', delayMs: 400 },
                fitButton
              ))
      )
    );
  }

  let mapControl = null;
  let mapControlRetry = null;
  let mapControlPageActive = true;
  let autoRefreshEnabled = false;
  try {
    autoRefreshEnabled = localStorage.getItem(AUTO_REFRESH_KEY) === 'true';
  } catch {
    /* Storage can be unavailable in private browsing. */
  }

  function stopAutoRefresh(state) {
    clearTimeout(state.autoTimer);
    state.autoTimer = null;
  }

  function disconnectAutoRefresh(state) {
    stopAutoRefresh(state);
    state.stopDataTracking?.();
    state.stopDataTracking = null;
    state.dataRequests?.clear();
  }

  function trackMapData(state) {
    if (state.stopDataTracking) return true;
    const client = nativeMapHttpClient();
    if (!client) return false;
    const requests = state.dataRequests;
    let connected = true;
    const requestId = client.interceptors.request.use((config) => {
      if (
        connected &&
        mapControl === state &&
        state.map &&
        new URL(config.url, location.href).pathname === '/live-map/api/georss'
      ) {
        requests.set(config, state.viewportSequence);
        renderMapRefresh(state);
      }
      return config;
    });
    const complete = (config) => {
      if (!connected) return;
      const generation = requests.get(config);
      if (!requests.delete(config)) return;
      if (mapControl === state && state.map) {
        // Failed attempts wait a full cycle too; they do not count as fresh data.
        if (generation === state.viewportSequence) state.due.data = Date.now() + AUTO_REFRESH_MS;
        renderMapRefresh(state);
        scheduleAutoRefresh(state);
      }
    };
    const responseId = client.interceptors.response.use(
      (response) => {
        complete(response.config);
        return response;
      },
      (error) => {
        complete(error.config);
        return Promise.reject(error);
      }
    );
    state.stopDataTracking = () => {
      connected = false;
      client.interceptors.request.eject(requestId);
      client.interceptors.response.eject(responseId);
    };
    return true;
  }

  function observeRouteRefresh(state, routing) {
    if (routing?.locked || routing?.error || !routing?.routes?.length) return;
    if (state.lastRoutes !== routing.routes) {
      state.lastRoutes = routing.routes;
      state.due.route = Date.now() + AUTO_REFRESH_MS;
    }
  }

  function scheduleAutoRefresh(state) {
    stopAutoRefresh(state);
    const tracking = mapControl === state && state.map ? trackMapData(state) : false;
    if (
      !autoRefreshEnabled ||
      mapControl !== state ||
      !state.map ||
      !mapControlPageActive ||
      document.hidden
    )
      return;
    const routing = routeBridge()?.routing;
    observeRouteRefresh(state, routing);
    const blocked =
      !tracking ||
      state.busy ||
      state.moving ||
      state.dataRequests.size ||
      activeRequest ||
      clearingRoute ||
      routing?.locked;
    const next = Math.min(
      state.map.getZoom() >= MIN_GEORSS_ZOOM ? state.due.data : Infinity,
      hasDirections() ? state.due.route : Infinity
    );
    if (!Number.isFinite(next)) return;
    const delay = blocked ? 1000 : Math.max(0, next - Date.now(), state.settleUntil - Date.now());
    state.autoTimer = setTimeout(() => {
      state.autoTimer = null;
      if (
        !autoRefreshEnabled ||
        mapControl !== state ||
        !state.map ||
        !mapControlPageActive ||
        document.hidden
      )
        return;
      // Read again after the timer; routing may have changed since scheduling.
      const routing = routeBridge()?.routing;
      observeRouteRefresh(state, routing);
      if (
        state.busy ||
        state.moving ||
        state.dataRequests.size ||
        activeRequest ||
        clearingRoute ||
        routing?.locked ||
        !trackMapData(state)
      ) {
        scheduleAutoRefresh(state);
        return;
      }
      const now = Date.now();
      const parts = {
        data: state.map.getZoom() >= MIN_GEORSS_ZOOM && now >= state.due.data,
        route: hasDirections() && now >= state.due.route,
        tiles: false,
      };
      if (parts.data || parts.route) void refreshMap(state, parts);
      else scheduleAutoRefresh(state);
    }, delay);
  }

  function renderAutoRefresh(state) {
    state.autoButton.dataset.enabled = String(autoRefreshEnabled);
    state.autoButton.classList.toggle('is-active', autoRefreshEnabled);
    state.autoSlash.style.display = autoRefreshEnabled ? 'none' : '';
    renderMapTooltips(state);
  }

  function cancelMapControlRetry() {
    clearTimeout(mapControlRetry?.timer);
    mapControlRetry = null;
  }

  function retryMapControls(recenter, zoomIn, zoomOut) {
    if (!mapControlPageActive) return;
    if (
      !mapControlRetry ||
      mapControlRetry.recenter !== recenter ||
      mapControlRetry.zoomIn !== zoomIn ||
      mapControlRetry.zoomOut !== zoomOut
    ) {
      cancelMapControlRetry();
      mapControlRetry = {
        recenter,
        zoomIn,
        zoomOut,
        remaining: 150,
        deadline: performance.now() + 15000,
        timer: null,
      };
    }
    const retry = mapControlRetry;
    if (retry.timer !== null || !retry.remaining || performance.now() >= retry.deadline) return;
    // React context/layer initialization need not produce an observed DOM change.
    // Keep startup retries bounded, coalesced, and independent of tile loading.
    retry.timer = setTimeout(() => {
      if (mapControlRetry !== retry) return;
      retry.timer = null;
      retry.remaining--;
      if (performance.now() >= retry.deadline) return;
      scheduleMount(false);
    }, 100);
  }

  function mapBridge(anchor) {
    const key = Object.keys(anchor).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key && anchor[key];
    if (!fiber) return null;
    let root = fiber;
    while (root.return) root = root.return;
    if (root.stateNode?.current) {
      const stack = [root.stateNode.current];
      fiber = null;
      for (let count = 0; stack.length && count < 20000; count++) {
        const node = stack.pop();
        if (node.stateNode === anchor) {
          fiber = node;
          break;
        }
        if (node.sibling) stack.push(node.sibling);
        if (node.child) stack.push(node.child);
      }
    }
    const isMap = (value) =>
      value &&
      typeof value.getOLMap === 'function' &&
      typeof value.getLayerByName === 'function' &&
      typeof value.getZoom === 'function' &&
      Number.isFinite(value.maxZoomLevel);
    for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
      if (isMap(fiber.memoizedProps?.value)) return fiber.memoizedProps.value;
      for (let context = fiber.dependencies?.firstContext; context; context = context.next) {
        if (isMap(context.memoizedValue)) return context.memoizedValue;
      }
    }
    return null;
  }

  function findMapFiber(state, match) {
    const key = Object.keys(state.recenter).find((name) => name.startsWith('__reactFiber$'));
    let root = key && state.recenter[key];
    if (!root) return null;
    while (root.return) root = root.return;
    const stack = [root.stateNode?.current || root];
    for (let count = 0; stack.length && count < 20000; count++) {
      const node = stack.pop();
      const result = match(node);
      if (result) return result;
      if (node.sibling) stack.push(node.sibling);
      if (node.child) stack.push(node.child);
    }
    return null;
  }

  function geoRssBridge(state) {
    return findMapFiber(state, (node) => {
      if (typeof node.type !== 'function') return null;
      const source = Function.prototype.toString.call(node.type);
      if (!source.includes('fetchGeoRssData') || !source.includes('Error rendering closures'))
        return null;
      let sequenceRef = null;
      for (let hook = node.memoizedState; hook; hook = hook.next) {
        if (!sequenceRef && Number.isFinite(hook.memoizedState?.current))
          sequenceRef = hook.memoizedState;
        const callback = Array.isArray(hook.memoizedState) && hook.memoizedState[0];
        // Waze uses Underscore debounce: cancel() exists, flush() does not.
        if (
          typeof callback !== 'function' ||
          typeof callback.cancel !== 'function' ||
          !state.map.mapEventHandlers?.has(callback)
        )
          continue;
        let closePopup = null;
        const last = node.updateQueue?.lastEffect;
        let effect = last?.next;
        const seen = new Set();
        while (effect && !seen.has(effect)) {
          seen.add(effect);
          if (
            effect.deps?.[0] === state.map &&
            effect.deps?.[1] === callback &&
            typeof effect.deps[2] === 'function'
          )
            closePopup = effect.deps[2];
          effect = effect.next;
        }
        return { refresh: callback, closePopup, sequenceRef };
      }
      return null;
    });
  }

  let mapHttpClient = null;
  let mapHttpScanAfter = 0;
  function nativeMapHttpClient() {
    if (mapHttpClient) return mapHttpClient;
    const now = performance.now();
    if (now < mapHttpScanAfter) return null;
    // Missing modules can arrive later; bound repeated discovery without caching failure forever.
    mapHttpScanAfter = now + 1000;
    const require = nativeWebpackRequire();
    if (!require) return null;
    for (const [id, factory] of Object.entries(require.m)) {
      const source = Function.prototype.toString.call(factory);
      if (!/\.AxiosHeaders\s*=/.test(source) || !/\.isAxiosError\s*=/.test(source)) continue;
      const exports = require(id);
      const client = exports.default || exports;
      if (
        typeof client.get === 'function' &&
        client.interceptors?.request?.use &&
        client.interceptors?.request?.eject &&
        client.interceptors?.response?.use &&
        client.interceptors?.response?.eject
      )
        return (mapHttpClient = client);
    }
    return null;
  }

  async function refreshMapData(state, run) {
    const bridge = geoRssBridge(state);
    if (!bridge) throw new Error('Waze GeoRSS refresh is unavailable');
    const client = nativeMapHttpClient();
    if (!client) throw new Error('Waze GeoRSS request tracking is unavailable');
    const controller = new AbortController();
    const { promise: responseReady, resolve: complete } = Promise.withResolvers();
    const nonce = `${Date.now()}-${run.id}`;
    let request = null;
    let sequence;
    const cancel = () => {
      controller.abort();
      complete({ cancelled: true });
    };
    run.controller.signal.addEventListener('abort', cancel, { once: true });
    // Moving the viewport supersedes this manual refresh. Leave Waze's next
    // debounced background load untouched instead of borrowing that request.
    state.ol.events.register('movestart', run, cancel);
    const owns = (config) => config && (config === request || config.params?._wlmt === nonce);
    // Keep tracking until Waze's native debounce actually starts its request.
    const requestId = client.interceptors.request.use((config) => {
      if (
        controller.signal.aborted ||
        new URL(config.url, location.href).pathname !== '/live-map/api/georss' ||
        request
      )
        return config;
      request = config;
      sequence = bridge.sequenceRef?.current;
      config.params = { ...config.params, _wlmt: nonce };
      if (!config.timeout) config.timeout = 15000;
      config.signal =
        config.signal && typeof AbortSignal.any === 'function'
          ? AbortSignal.any([config.signal, controller.signal])
          : config.signal || controller.signal;
      // Axios already captured the current chain; subsequent calls stay native.
      client.interceptors.request.eject(requestId);
      return config;
    });
    const responseId = client.interceptors.response.use(
      (value) => {
        if (owns(value.config)) complete({ response: value });
        return value;
      },
      (error) => {
        if (owns(error.config)) complete({ error });
        return Promise.reject(error);
      }
    );
    const deadline = setTimeout(
      () => complete({ error: new Error('Waze GeoRSS refresh timed out') }),
      20000
    );
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(deadline);
      run.controller.signal.removeEventListener('abort', cancel);
      state.ol.events.unregister('movestart', run, cancel);
      client.interceptors.request.eject(requestId);
      client.interceptors.response.eject(responseId);
      controller.abort();
    };
    run.cleanups.add(cleanup);
    try {
      bridge.refresh();
      const outcome = await responseReady;
      if (outcome.cancelled || run.controller.signal.aborted || mapControl !== state)
        return 'cancelled';
      if (outcome.error) throw outcome.error;
      // The HTTP interceptor runs before Waze parses and renders the response.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (controller.signal.aborted || mapControl !== state) return 'cancelled';
      if (bridge.sequenceRef && sequence !== bridge.sequenceRef.current) return 'cancelled';
      const { response } = outcome;
      if (
        !response ||
        response.status < 200 ||
        response.status >= 300 ||
        !response.data ||
        typeof response.data !== 'object' ||
        Array.isArray(response.data)
      ) {
        throw new Error('Waze GeoRSS did not return map data');
      }
      // Popups contain snapshots. Close the old popup instead of showing stale details.
      bridge.closePopup?.();
      return 'ok';
    } finally {
      cleanup();
      run.cleanups.delete(cleanup);
    }
  }

  function sameRoute(a, b) {
    return (
      Array.isArray(a?.latLngs) &&
      a.latLngs.length > 0 &&
      a.latLngs.length === b?.latLngs?.length &&
      a.latLngs.every((point, index) => samePoint(point, b.latLngs[index]))
    );
  }

  async function refreshMapRoute(state, run) {
    const before = routeBridge()?.routing;
    if (!before || !hasDirections() || clearingRoute)
      throw new Error('Waze route refresh is unavailable');
    const selected = before.highlightedRoute;
    // The UI can reconnect to another map while this request is completing.
    const map = state.map;
    const originalFit = map.zoomToExtent;
    const ownFit = Object.getOwnPropertyDescriptor(map, 'zoomToExtent');
    const sameDirections = (routing) =>
      samePoint(before.from.latLng, routing?.from?.latLng) &&
      samePoint(before.to.latLng, routing?.to?.latLng) &&
      before.at === routing.at &&
      before.reverse === routing.reverse;
    // Suppress only fitting the refreshed route bounds, not arbitrary place/cluster fits.
    const fit = function (bounds, ...args) {
      const routing = routeBridge()?.routing;
      if (sameDirections(routing) && Array.isArray(bounds) && bounds.length === 4) {
        const points = [
          routing.from.latLng,
          routing.to.latLng,
          ...(routing.routes || []).flatMap((route) => route.latLngs || []),
        ];
        let minLat = Infinity,
          maxLat = -Infinity,
          minLng = Infinity,
          maxLng = -Infinity;
        for (const point of points) {
          minLat = Math.min(minLat, point.lat);
          maxLat = Math.max(maxLat, point.lat);
          minLng = Math.min(minLng, point.lng);
          maxLng = Math.max(maxLng, point.lng);
        }
        if (
          Math.abs(bounds[1] - minLat) < 1e-9 &&
          Math.abs(bounds[3] - maxLat) < 1e-9 &&
          bounds[0] <= minLng &&
          bounds[2] >= maxLng
        )
          return;
      }
      return originalFit.apply(this, [bounds, ...args]);
    };
    if (typeof originalFit === 'function') map.zoomToExtent = fit;
    const restoreFit = () => {
      if (map.zoomToExtent === fit) {
        if (ownFit) Object.defineProperty(map, 'zoomToExtent', ownFit);
        else delete map.zoomToExtent;
      }
    };
    run.cleanups.add(restoreFit);
    try {
      const result = await updateRoute(() => {}, true);
      const current = routeBridge()?.routing;
      if (
        run.controller.signal.aborted ||
        mapControl !== state ||
        result === null ||
        !sameDirections(current)
      )
        return 'cancelled';
      if (!result) throw new Error('Waze could not refresh the route');
      const match = current.routes?.find((route) => sameRoute(selected, route));
      if (
        match &&
        current.highlightedRoute === current.routes[0] &&
        match !== current.highlightedRoute
      ) {
        const store = findMapFiber(state, (node) => {
          const candidates = [node.memoizedProps?.value];
          for (let context = node.dependencies?.firstContext; context; context = context.next)
            candidates.push(context.memoizedValue);
          return candidates.find(
            (value) => value?.state?.routing === current && typeof value.dispatch === 'function'
          );
        });
        if (!store) throw new Error('Waze route selection could not be restored');
        store.dispatch({ type: 'HIGHLIGHT', payload: match });
      }
      // Let native route-layer passive effects run while the fit guard is installed.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return 'ok';
    } finally {
      restoreFit();
      run.cleanups.delete(restoreFit);
    }
  }

  async function refreshMap(state, parts = { tiles: true, data: true, route: hasDirections() }) {
    if (
      mapControl !== state ||
      !state.map ||
      state.busy ||
      state.moving ||
      state.dataRequests.size ||
      Date.now() < state.settleUntil ||
      activeRequest ||
      clearingRoute ||
      routeBridge()?.routing.locked
    )
      return;
    parts = { ...parts, data: Boolean(parts.data) && state.map.getZoom() >= MIN_GEORSS_ZOOM };
    if (!Object.values(parts).some(Boolean)) {
      scheduleAutoRefresh(state);
      return;
    }
    const run = { id: ++state.sequence, controller: new AbortController(), cleanups: new Set() };
    state.run = run;
    state.busy = true;
    state.tileFailed = false;
    stopAutoRefresh(state);
    state.parts = Object.fromEntries(
      Object.entries(parts)
        .filter(([, enabled]) => enabled)
        .map(([part]) => [part, 'pending'])
    );
    renderMapRefresh(state);
    const execute = async (part, action) => {
      try {
        const result = await action();
        if (state.run === run) {
          state.parts[part] = result || 'ok';
          if (part in state.due) state.due[part] = Date.now() + AUTO_REFRESH_MS;
        }
      } catch (error) {
        if (state.run === run)
          state.parts[part] = run.controller.signal.aborted ? 'cancelled' : 'error';
        if (state.run === run && part in state.due) state.due[part] = Date.now() + AUTO_REFRESH_MS;
        if (!run.controller.signal.aborted)
          console.warn(`[Waze Live Map Toolkit] Cannot refresh ${part}`, error);
      }
    };
    const jobs = [];
    if (parts.tiles)
      jobs.push(
        execute(
          'tiles',
          () =>
            new Promise((resolve, reject) => {
              const finish = (error = false) => {
                if (state.finish !== finish) return;
                clearTimeout(state.timer);
                state.timer = null;
                state.finish = null;
                if (error === true) reject(new Error('Map tiles could not be reloaded'));
                else resolve('ok');
              };
              state.finish = finish;
              run.cleanups.add(() => finish(true));
              state.timer = setTimeout(() => finish(true), 15000);
              try {
                if (!state.layer.redraw(true)) state.finish?.(true);
              } catch (error) {
                state.finish?.(true);
              }
            })
        )
      );
    if (parts.data) jobs.push(execute('data', () => refreshMapData(state, run)));
    if (state.parts.route) jobs.push(execute('route', () => refreshMapRoute(state, run)));
    await Promise.allSettled(jobs);
    for (const cleanup of run.cleanups) cleanup();
    if (mapControl !== state || state.run !== run) return;
    state.run = null;
    state.busy = false;
    renderMapRefresh(state);
    scheduleAutoRefresh(state);
  }

  function disconnectMapControls(state) {
    disconnectAutoRefresh(state);
    clearTimeout(state.moveTimer);
    state.moveTimer = null;
    if (!state.map) return;
    state.run?.controller.abort();
    for (const cleanup of state.run?.cleanups || []) cleanup();
    state.run = null;
    state.busy = false;
    state.parts = {};
    clearTimeout(state.timer);
    state.timer = null;
    state.ol.events.unregister('zoomend', state, state.updateZoom);
    state.ol.events.unregister('movestart', state, state.onMoveStart);
    state.ol.events.unregister('moveend', state, state.onMoveEnd);
    state.moving = false;
    state.layer.events.unregister('loadend', state, state.onTilesLoaded);
    state.layer.events.unregister('tileerror', state, state.onTileError);
    // Restore only our own configuration, without overwriting another extension.
    if (state.layer.resolutions === state.resolutions) {
      if (state.ol.div?.isConnected && state.map.getZoom() > state.original.maxZoomLevel) {
        state.ol.setCenter(null, state.original.maxZoomLevel);
      }
      Object.assign(state.layer, state.original.layer);
    }
    if (state.map.maxZoomLevel === MAX_MAP_ZOOM) {
      state.map.maxZoomLevel = state.original.maxZoomLevel;
    }
    state.map = null;
    state.ol = null;
    state.layer = null;
    for (const element of [state.button, state.valueText]) {
      element.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })
      );
    }
    updateMapZoom(state);
  }

  function unmountMapControls() {
    const state = mapControl;
    if (!state) return;
    mapControl = null;
    state.recenter.removeEventListener('click', state.onRecenter, true);
    disconnectMapControls(state);
    state.root?.unmount();
    state.autoRoot?.unmount();
    state.valueRoot?.unmount();
    state.resizeObserver?.disconnect();
    if (state.desktopControls) {
      state.desktopControls.removeAttribute('data-wlmt-map-controls');
      state.desktopControls.style.removeProperty('--wlmt-controls-bottom');
      state.desktopControls.style.removeProperty('--wlmt-zoom-extra-height');
    }
    state.host.remove();
    state.value.remove();
  }

  function renderMapTooltips(state) {
    if (!state.runtime) return;
    const label = t('refreshMap');
    const autoLabel = t(autoRefreshEnabled ? 'autoRefreshOn' : 'autoRefreshOff');
    const signature = JSON.stringify([label, state.zoomLabel, autoLabel]);
    if (state.tooltipSignature === signature) return;
    state.tooltipSignature = signature;
    const { React, Tooltip } = state.runtime;
    state.root.render(
      React.createElement(
        Tooltip,
        { text: label, placement: 'left' },
        React.createElement('span', { ref: state.attachButton })
      )
    );
    state.autoRoot.render(
      React.createElement(
        Tooltip,
        { text: autoLabel, placement: 'left' },
        React.createElement('span', { ref: state.attachAutoButton })
      )
    );
    state.valueRoot.render(
      React.createElement(
        Tooltip,
        { text: state.zoomLabel, placement: 'left' },
        React.createElement('span', { ref: state.attachValue })
      )
    );
  }

  function updateMapZoom(state) {
    const zoom = state.map?.getZoom();
    const ready = Number.isFinite(zoom);
    state.valueText.textContent = ready ? String(Math.round(zoom * 100) / 100) : '--';
    const label = ready
      ? `${t('zoomLevel')}: ${state.valueText.textContent}/${state.map.maxZoomLevel}`
      : t('zoomLevel');
    if (state.zoomLabel !== label) {
      state.zoomLabel = label;
      renderMapTooltips(state);
    }
    if (!ready) return;
    for (const [link, disabled] of [
      [state.zoomIn, zoom >= MAX_MAP_ZOOM || zoom >= state.layer.numZoomLevels - 1],
      [state.zoomOut, zoom <= state.map.minZoomLevel || zoom <= state.ol.getMinZoom()],
    ]) {
      link.setAttribute('data-disabled', String(disabled));
      link.classList.toggle('wz-map-ol-zoom-link-disabled', disabled);
      if (disabled) link.setAttribute('tabindex', '-1');
      else link.removeAttribute('tabindex');
    }
  }

  function renderMapRefresh(state) {
    if (mapControl !== state) return;
    const label = t('refreshMap');
    const disabled =
      !state.map ||
      state.busy ||
      state.moving ||
      Boolean(state.dataRequests.size) ||
      Date.now() < state.settleUntil ||
      Boolean(activeRequest) ||
      clearingRoute ||
      Boolean(routeBridge()?.routing.locked);
    const signature = JSON.stringify([label, state.busy, disabled]);
    if (state.signature === signature) return;
    state.signature = signature;
    state.button.setAttribute('data-disabled', String(disabled));
    state.button.setAttribute('data-busy', String(state.busy));
    const icon = document.createElement(state.busy ? 'span' : 'i');
    icon.className = state.busy ? 'wz-spinner' : 'w-icon w-icon-refresh';
    state.button.replaceChildren(icon);
    renderMapTooltips(state);
  }

  function mountMapControls() {
    // Waze replaces the recenter glyph with a spinner/off glyph while locating.
    // The geolocation action stays on the button in every state.
    const recenter = document.querySelector(
      '.wz-map-control-container button.wz-control-button[data-event-action="geolocation_request"]'
    );
    const zoomIn = document.querySelector('.wz-map-ol-zoom-in');
    const zoomOut = document.querySelector('.wz-map-ol-zoom-out');
    if (!recenter || !zoomIn || !zoomOut || zoomIn.parentElement !== zoomOut.parentElement) {
      cancelMapControlRetry();
      unmountMapControls();
      return;
    }
    if (mapControl && (mapControl.zoomIn !== zoomIn || mapControl.zoomOut !== zoomOut))
      unmountMapControls();
    if (!mapControl) {
      const host = document.createElement('div');
      host.id = `${MAP_REFRESH_ID}-host`;
      host.className = 'wz-map-control-container';
      const value = document.createElement('span');
      value.id = ZOOM_VALUE_ID;
      // Let OpenLayers consume gestures here just like its native +/- controls.
      value.className = 'olButton';
      const tooltipHost = document.createElement('div');
      const button = document.createElement('button');
      button.id = MAP_REFRESH_ID;
      button.type = 'button';
      button.className = 'wz-control-button';
      tooltipHost.append(button);
      const autoTooltipHost = document.createElement('div');
      const autoButton = document.createElement('button');
      autoButton.id = AUTO_REFRESH_ID;
      autoButton.type = 'button';
      autoButton.className = button.className;
      // One outer refresh arrow doubles as the clock face, keeping the 24px icon clear.
      const svgElement = (tag, attributes) => {
        const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
        return element;
      };
      const svg = svgElement('svg', {
        viewBox: '0 0 24 24',
        width: '24',
        height: '24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      });
      const autoSlash = svgElement('path', { d: 'M3 3l18 18' });
      svg.append(
        svgElement('path', { d: 'M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8 M21 3v5h-5' }),
        svgElement('path', { d: 'M12 7v5l4 2' }),
        autoSlash
      );
      autoButton.append(svg);
      autoTooltipHost.append(autoButton);
      host.append(autoTooltipHost, tooltipHost);
      const valueText = document.createElement('span');
      value.append(valueText);
      const state = {
        map: null,
        ol: null,
        layer: null,
        recenter,
        zoomIn,
        zoomOut,
        host,
        value,
        button,
        tooltipHost,
        valueText,
        runtime: null,
        root: null,
        valueRoot: null,
        desktopControls: null,
        busy: false,
        timer: null,
        sequence: 0,
        run: null,
        parts: {},
        autoButton,
        autoSlash,
        autoTooltipHost,
        autoTimer: null,
        autoRoot: null,
        dataRequests: new Map(),
        due: { data: Date.now() + AUTO_REFRESH_MS, route: Date.now() + AUTO_REFRESH_MS },
        moving: false,
        viewportSequence: 0,
        settleUntil: 0,
      };
      mapControl = state;
      state.onRecenter = () => {
        state.locationRequested = true;
        state.locationPending = false;
      };
      recenter.addEventListener('click', state.onRecenter, true);
      button.addEventListener('click', () => refreshMap(state));
      autoButton.addEventListener('click', () => {
        autoRefreshEnabled = !autoRefreshEnabled;
        try {
          localStorage.setItem(AUTO_REFRESH_KEY, String(autoRefreshEnabled));
        } catch {
          /* Keep the session preference. */
        }
        if (autoRefreshEnabled) {
          state.due.data = Date.now() + AUTO_REFRESH_MS;
          state.due.route = Date.now() + AUTO_REFRESH_MS;
        }
        renderAutoRefresh(state);
        scheduleAutoRefresh(state);
      });
      state.attachAutoButton = (wrapper) => {
        if (!wrapper) return;
        wrapper.append(autoButton);
        if (state.restoreAutoFocus) {
          state.restoreAutoFocus = false;
          autoButton.focus({ preventScroll: true });
        }
      };
      state.attachButton = (wrapper) => {
        if (!wrapper) return;
        wrapper.append(button);
        if (state.restoreButtonFocus) {
          state.restoreButtonFocus = false;
          button.focus({ preventScroll: true });
        }
      };
      state.attachValue = (wrapper) => {
        if (wrapper) wrapper.append(valueText);
      };
      state.adjustPosition = () =>
        state.desktopControls?.style.setProperty(
          '--wlmt-zoom-extra-height',
          `${Math.ceil(value.getBoundingClientRect().height) || 15}px`
        );
      if (typeof ResizeObserver === 'function') {
        state.resizeObserver = new ResizeObserver(state.adjustPosition);
        state.resizeObserver.observe(value);
      }
      state.updateZoom = () => {
        updateMapZoom(state);
        scheduleAutoRefresh(state);
      };
      state.onMoveStart = () => {
        state.moving = true;
        ++state.viewportSequence;
        stopAutoRefresh(state);
        renderMapRefresh(state);
      };
      state.onMoveEnd = () => {
        state.moving = false;
        // Waze's GeoRSS handler is debounced by 500 ms.
        state.settleUntil = Date.now() + 750;
        renderMapRefresh(state);
        clearTimeout(state.moveTimer);
        state.moveTimer = setTimeout(() => {
          state.moveTimer = null;
          if (mapControl !== state || !state.map) return;
          renderMapRefresh(state);
          scheduleAutoRefresh(state);
        }, 750);
        scheduleAutoRefresh(state);
      };
      const hover = (enter, target = button) =>
        target.dispatchEvent(
          new MouseEvent(enter ? 'mouseover' : 'mouseout', {
            bubbles: true,
            relatedTarget: enter ? null : document.body,
          })
        );
      host.addEventListener('focusin', (event) => hover(true, event.target));
      host.addEventListener('focusout', (event) => hover(false, event.target));
      host.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') hover(false, event.target);
      });
      state.updateZoom();
      renderMapRefresh(state);
      renderAutoRefresh(state);
    }
    const state = mapControl;
    // Reuse the roots/listeners when Waze replaces only its location control.
    if (state.recenter !== recenter) {
      state.recenter.removeEventListener('click', state.onRecenter, true);
      recenter.addEventListener('click', state.onRecenter, true);
    }
    state.recenter = recenter;
    if (state.locationRequested) {
      if (recenter.classList.contains('is-pending') || recenter.querySelector('.wz-spinner')) {
        state.locationPending = true;
      } else if (
        recenter.classList.contains('is-error') ||
        recenter.classList.contains('is-unavailable') ||
        recenter.querySelector('.w-icon-recenter-off')
      ) {
        state.locationRequested = false;
      } else if (state.locationPending && recenter.classList.contains('is-updated')) {
        state.locationRequested = false;
        state.ol?.setCenter(null, 16);
      }
    }
    const desktop = recenter.closest('.wz-desktop-controls');
    if (state.desktopControls !== desktop) {
      state.desktopControls?.removeAttribute('data-wlmt-map-controls');
      state.desktopControls?.style.removeProperty('--wlmt-controls-bottom');
      state.desktopControls?.style.removeProperty('--wlmt-zoom-extra-height');
      state.desktopControls = desktop;
      if (desktop) {
        const bottom =
          desktop.style.getPropertyValue('--wlmt-controls-bottom') ||
          getComputedStyle(desktop).bottom;
        desktop.style.setProperty(
          '--wlmt-controls-bottom',
          bottom && bottom !== 'auto' ? bottom : '130px'
        );
        desktop.setAttribute('data-wlmt-map-controls', '');
      }
    }
    // Waze nests the location button's container inside another control container.
    // Insert beside the outer control, directly under its native wrapper.
    let locationHost = recenter.closest('.wz-map-control-container');
    const wrapper = recenter.closest('.wz-custom-controls-wrapper');
    if (wrapper) {
      while (locationHost.parentElement !== wrapper) locationHost = locationHost.parentElement;
    }
    if (locationHost.previousElementSibling !== state.host) locationHost.before(state.host);
    if (zoomIn.nextElementSibling !== state.value) zoomIn.after(state.value);
    state.adjustPosition?.();
    const map = mapBridge(recenter);
    const ol = map?.getOLMap();
    const layer = map?.getLayerByName('LIVEMAP_TILES');
    const usable = Boolean(
      map &&
      ol &&
      ol.baseLayer === layer &&
      Array.isArray(layer?.resolutions) &&
      layer.resolutions.length &&
      typeof layer.redraw === 'function' &&
      ol.events?.register &&
      ol.events?.unregister &&
      layer.events?.register &&
      layer.events?.unregister
    );
    if (state.map && (!usable || state.map !== map || state.layer !== layer || state.ol !== ol)) {
      disconnectMapControls(state);
    }
    if (usable && !state.map) {
      state.map = map;
      state.ol = ol;
      state.layer = layer;
      state.original = {
        maxZoomLevel: map.maxZoomLevel,
        layer: {
          resolutions: layer.resolutions,
          numZoomLevels: layer.numZoomLevels,
          minResolution: layer.minResolution,
        },
      };
      // Preserve Waze's existing resolution progression and extend it to level 19.
      state.resolutions = layer.resolutions.slice();
      while (state.resolutions.length <= MAX_MAP_ZOOM) {
        state.resolutions.push(state.resolutions[state.resolutions.length - 1] / 2);
      }
      Object.assign(layer, {
        resolutions: state.resolutions,
        numZoomLevels: state.resolutions.length,
        minResolution: state.resolutions.at(-1),
      });
      map.maxZoomLevel = MAX_MAP_ZOOM;
      state.onTilesLoaded = () => {
        const finish = state.finish;
        queueMicrotask(() => {
          // redraw() can unload the old grid before starting the replacement grid.
          if (
            mapControl === state &&
            state.layer === layer &&
            state.finish === finish &&
            !layer.loading &&
            !(layer.numLoadingTiles > 0)
          ) {
            finish?.(state.tileFailed === true);
          }
        });
      };
      state.onTileError = () => {
        if (state.finish) state.tileFailed = true;
      };
      ol.events.register('zoomend', state, state.updateZoom);
      ol.events.register('movestart', state, state.onMoveStart);
      ol.events.register('moveend', state, state.onMoveEnd);
      layer.events.register('loadend', state, state.onTilesLoaded);
      layer.events.register('tileerror', state, state.onTileError);
    }
    if (!state.runtime) {
      const runtime = nativeTooltipRuntime();
      if (runtime) {
        state.restoreButtonFocus = document.activeElement === state.button;
        state.restoreAutoFocus = document.activeElement === state.autoButton;
        state.runtime = runtime;
        state.root = runtime.createRoot(state.tooltipHost);
        state.autoRoot = runtime.createRoot(state.autoTooltipHost);
        state.valueRoot = runtime.createRoot(state.value);
        renderMapTooltips(state);
      }
    }
    if (!state.map || !state.runtime) retryMapControls(recenter, zoomIn, zoomOut);
    else cancelMapControlRetry();
    state.updateZoom();
    renderMapRefresh(state);
    renderAutoRefresh(state);
  }

  function unmountVehicles() {
    if (!vehicleControl) return;
    vehicleControl.root?.unmount();
    vehicleControl.row.remove();
    vehicleControl = null;
  }

  function mountClear(title) {
    if (!title || !hasDirections()) {
      clearControl?.host.remove();
      clearControl = null;
      return;
    }
    if (!clearControl) {
      const host = document.createElement('div');
      host.id = `${CLEAR_ID}-host`;
      const button = document.createElement('button');
      button.id = CLEAR_ID;
      button.type = 'button';
      button.className = 'wz-sidebar-btn wz-icon w-icon-x w-icon';
      button.addEventListener('click', clearRoute);
      host.append(button);
      clearControl = { host, button };
    }
    const { host, button } = clearControl;
    if (host.parentElement !== title) title.append(host);
    button.setAttribute('data-disabled', String(clearingRoute));
    button.setAttribute('data-busy', String(clearingRoute));
  }

  function mountVehicles(title) {
    if (!vehicleControl) {
      const row = document.createElement('div');
      row.id = ID;
      row.addEventListener('mouseover', (event) => {
        const button = event.target.closest('wz-button[data-vehicle]');
        const shadow = button?.shadowRoot;
        if (!shadow || shadow.querySelector('[data-wlmt-selected-hover]')) return;
        // Waze does not expose the hover layer as a CSS part or custom property.
        // Scope this override to our own buttons and retain keyboard/press feedback.
        const style = document.createElement('style');
        style.setAttribute('data-wlmt-selected-hover', '');
        style.textContent = `
          :host([data-selected="true"]) .wz-button.primary:hover:not(:focus-visible):not(:active) .color-layer {
            background-color: transparent;
          }
        `;
        shadow.append(style);
      });
      const hover = (event, enter) => {
        const button = event.target.closest('wz-button');
        if (!vehicleControl?.root || !button || button.parentElement === row) return;
        button.parentElement.dispatchEvent(
          new MouseEvent(enter ? 'mouseover' : 'mouseout', {
            bubbles: true,
            relatedTarget: enter ? null : document.body,
          })
        );
      };
      row.addEventListener('focusin', (event) => hover(event, true));
      row.addEventListener('focusout', (event) => hover(event, false));
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') hover(event, false);
      });
      vehicleControl = { row, root: null, signature: null };
    }
    const { row } = vehicleControl;
    if (title.nextElementSibling !== row) title.after(row);
    const selected = selectedType();
    const runtime = nativeTooltipRuntime();
    const actions = vehicles.map((vehicle) => ({
      label: t(`vehicles.${vehicle.type}`),
      icon: vehicle.icon,
      props: {
        'data-vehicle': vehicle.type,
        'data-selected': String(vehicle.type === selected),
        disabled: vehicle.type === selected,
        color: vehicle.type === selected ? 'primary' : 'clear-icon',
      },
      onClick: () => {
        if (vehicle.type !== selectedType()) selectVehicle(vehicle.type);
      },
    }));
    const signature = JSON.stringify([
      selected,
      actions.map((action) => action.label),
      Boolean(runtime),
    ]);
    if (vehicleControl.signature === signature) return;
    vehicleControl.signature = signature;
    if (runtime) {
      if (!vehicleControl.root) {
        row.replaceChildren();
        vehicleControl.root = runtime.createRoot(row);
      }
      const { React, Tooltip } = runtime;
      vehicleControl.root.render(
        actions.map((action, index) =>
          React.createElement(
            Tooltip,
            { key: index, text: action.label, placement: 'top', delayMs: 400 },
            React.createElement(
              'wz-button',
              {
                type: 'button',
                size: 'sm',
                ...action.props,
                onClick: action.onClick,
              },
              React.createElement('i', {
                className: `w-icon w-icon-${action.icon}`,
              })
            )
          )
        )
      );
    } else {
      // Keep controls usable while Waze's tooltip runtime is still loading.
      row.replaceChildren(
        ...actions.map((action) => {
          const button = document.createElement('wz-button');
          for (const [name, value] of Object.entries({
            type: 'button',
            size: 'sm',
            ...action.props,
            title: action.label,
          })) {
            if (typeof value === 'boolean') button.toggleAttribute(name, value);
            else button.setAttribute(name, value);
          }
          const icon = document.createElement('i');
          icon.className = `w-icon w-icon-${action.icon}`;
          button.append(icon);
          button.addEventListener('click', action.onClick);
          return button;
        })
      );
    }
  }

  // Isolate script integration failures; Waze still owns requests and errors.
  const integrationWarnings = new Map();
  function runIntegration(name, action) {
    try {
      const result = action();
      integrationWarnings.delete(name);
      return result;
    } catch (error) {
      const signature = `${error?.name}: ${error?.message}`;
      if (integrationWarnings.get(name) !== signature) {
        integrationWarnings.set(name, signature);
        console.warn(`[Waze Live Map Toolkit] Cannot update ${name}`, error);
      }
    }
  }

  // Waze mounts and replaces its React panels after navigation and search.
  function mount(full = true) {
    runIntegration('translations', readTranslations);
    runIntegration('styles', addStyle);
    runIntegration('map controls', mountMapControls);
    const title = document.querySelector('.wm-routing__title');
    runIntegration('clear directions', () => mountClear(title));
    if (!title) {
      runIntegration('avoid options', unmountAvoids);
      runIntegration('route refresh', unmountRefresh);
      runIntegration('vehicles', unmountVehicles);
      return;
    }
    runIntegration('route refresh', mountRefresh);
    runIntegration('vehicles', () => mountVehicles(title));
    runIntegration('avoid options', mountAvoids);
    if (full) runIntegration('route details', mountRouteChips);
  }

  // State changes only need controls; DOM/navigation changes also refresh routes.
  // A full update always wins when several signals arrive before the next frame.
  let pending = false;
  let pendingFull = false;
  function scheduleMount(full = true) {
    pendingFull ||= full;
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const full = pendingFull;
      pendingFull = false;
      mount(full);
    });
  }

  const ownedUI = `#${ID}, #${AVOID_ID}, #${REFRESH_ID}-host, #${CLEAR_ID}-host, #${MAP_REFRESH_ID}-host, #${ZOOM_VALUE_ID}, #${STYLE_ID}, .wlmt-avoid-menu, .wlmt-route-badges, .wlmt-average-speed`;
  const wazeUI =
    '.wm-cards, .wm-routing, .wm-routing__title, #search-suggestions, .wm-routes__header, .wm-routes-item-desktop, #i18n-strings, .wz-map-control-container, .wz-custom-controls-wrapper, .wz-map-ol-zoom-control';
  function affectsRouting(record) {
    const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (record.type === 'attributes') return target?.matches('.wm-cards');
    // React roots, dropdown portals and badges manage their own contents.
    if (target?.closest(ownedUI)) return false;
    const added = [...record.addedNodes];
    const removed = [...record.removedNodes];
    if (
      !removed.length &&
      added.length &&
      added.every((node) => node.nodeType === 1 && node.matches(ownedUI))
    )
      return false;
    if (target?.closest(wazeUI)) return true;
    // Observe the document for replacement panels, without scanning route data
    // for unrelated map markers, tooltips or other page mutations.
    return [...added, ...removed].some(
      (node) => node.nodeType === 1 && (node.matches(wazeUI) || node.querySelector(wazeUI))
    );
  }
  const observer = new MutationObserver((records) => {
    if (records.some(affectsRouting)) scheduleMount();
  });
  observer.observe(document.documentElement, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  const navigationMount = () => {
    mapControlPageActive = true;
    cancelMapControlRetry();
    scheduleMount();
    if (mapControl) scheduleAutoRefresh(mapControl);
  };
  document.addEventListener('visibilitychange', () => {
    if (mapControl) scheduleAutoRefresh(mapControl);
  });
  window.addEventListener('popstate', navigationMount);
  window.addEventListener('pageshow', navigationMount);
  window.addEventListener('pagehide', () => {
    mapControlPageActive = false;
    cancelMapControlRetry();
    if (mapControl) stopAutoRefresh(mapControl);
  });
  customElements.whenDefined('wz-checkbox').then(() => scheduleMount());
  scheduleMount();
})();
