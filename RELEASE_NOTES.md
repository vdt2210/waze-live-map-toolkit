# Waze Live Map Toolkit v1.3.0

- Rename Waze Live Map Route Toolkit to Waze Live Map Toolkit to reflect its map and routing features.
- Show refresh and zoom controls before map context or native tooltips are ready, then connect them with bounded startup retries.
- Keep controls mounted during map reconnection and preserve keyboard focus when tooltips become available.
- Cancel active map refresh jobs and release listeners, request interceptors, and temporary route-fit overrides when the map disconnects.
- Allow live traffic refresh without depending on tooltip discovery.
- Clamp saved startup zoom in `livemapMapPosition` to Waze's native 3–17 range, preserving coordinates. Zoom up to 19 remains available after startup.

The userscript filename, namespace, and repository URL remain unchanged. Update the existing script installation to receive the new name and document-start behavior.

Validation: script syntax, eight automated test files, and whitespace checks. Live Waze integration and userscript-manager injection timing still need browser verification.
