# Waze Live Map Toolkit

Refresh maps and live traffic on Waze Live Map, zoom up to level 19, and plan routes by vehicle with your preferred road options.

> An unofficial community project, not affiliated with or endorsed by Google or Waze.

## Features

- Switch between Car, Motorcycle, and Taxi routes.
- Avoid tolls, unpaved roads, ferries, freeways, and difficult turns.
- Show more route details, such as alerts, avg. speed, tolls, and traffic jams.
- Zoom up to level 19. The current level appears between the zoom buttons.
- Refresh map tiles and live traffic data, plus the route list.
- Fit the selected route in the map view.
- Auto refresh updates map data every minute.
- Supported languages: **VN | EN**.

## Installation

1. Install a userscript manager, such as Tampermonkey.
2. Open [the script on Greasy Fork](https://greasyfork.org/en/scripts/606237-waze-live-map-toolkit), click **Install this script**, and confirm installation in your userscript manager.
3. Open or reload [Waze Live Map](https://www.waze.com/live-map).

Alternatively, create a new script in your userscript manager, paste the contents of [this file](./waze-live-map-toolkit.user.js), and save.

The script works with the desktop layout of Waze Live Map, including the beta website. It does **NOT** support the mobile layout.

## Usage

1. Click the Car, Motorcycle, or Taxi icon to view routes for that vehicle.
2. Expand **Avoid** to adjust tolls, ferries, freeways, difficult turns, and unpaved roads.
3. Enter your starting point and destination.
4. In direction mode, click **X** to the right of the directions title to quick exit direction mode.
5. Click **Refresh map** above **Show my location** to quick refresh map data. If directions are active, it also recalculates the route.
6. Click **Refresh route** in the route header to recalculate directions only.
7. Use the clock/refresh button above **Refresh map** to toggle auto refresh on or off.

## Defaults

| Setting               | Default value                                                            |
| --------------------- | ------------------------------------------------------------------------ |
| Vehicle               | Car                                                                      |
| Avoid tolls           | Off                                                                      |
| Avoid ferries         | Off                                                                      |
| Avoid freeways        | Off                                                                      |
| Avoid difficult turns | On                                                                       |
| Unpaved roads         | Don't allow                                                              |
| Avoid panel           | Collapsed                                                                |
| Auto refresh          | Off; when enabled, every 60 seconds per traffic/route update             |
| Language              | Vietnamese or English based on the Waze page language; otherwise English |

## Troubleshooting

- If vehicle or avoid options are missing, make sure the script is enabled, then reload the page.
- If a route update fails, click **Refresh route** in the route header once Waze finishes loading.
- If the controls stop updating routes, check for a newer script version. Changes to Waze's website can break compatibility.
- If the problem persists, report a bug on [GitHub Issues](https://github.com/vdt2210/waze-live-map-toolkit/issues).

Available routes depend on Waze and your region. Different vehicle types may show the same route.

## Privacy

This script adds no analytics or separate data collection service. Route requests are handled by Waze.

## Disclaimer and third-party rights

This is an independent, unofficial project. It is not affiliated with, endorsed by, sponsored by, or supported by Google or Waze.

Google, Waze, and their related names, logos, and trademarks belong to their respective owners. They are referenced only to identify the service this script works with. Maps, routing data, and other third-party content remain the property of their respective owners.

The [MIT license](./LICENSE) covers only this project's original code and documentation. It grants no rights to Google or Waze trademarks, services, or content. Use of those services remains subject to their applicable terms.

Provided "as is," without warranty. Compatibility and route accuracy are not guaranteed. This disclaimer does not grant permission to use protected material.

## Author and license

Created by **vdt2210**. Licensed under [MIT](./LICENSE).
