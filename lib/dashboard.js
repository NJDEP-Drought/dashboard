'use strict';

// Expose Python-defined colors to CSS (dashboard.css reads these via var())
var rootStyle = document.documentElement.style;
rootStyle.setProperty('--color-gw',     CONFIG.colors.gw);
rootStyle.setProperty('--color-sf',     CONFIG.colors.sf);
rootStyle.setProperty('--color-precip', CONFIG.colors.precip);

// =========================================================================
// MAP — CartoDB Positron tiles (matches folium tiles='Cartodb Positron')
// =========================================================================

var map = L.map('leaflet-map', { preferCanvas: true })
           .setView(CONFIG.map.center, CONFIG.map.zoom);

L.tileLayer(
    'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
    {
        attribution: "Tiles courtesy of the <a href='https://usgs.gov/'>U.S. Geological Survey</a>",
        maxZoom: 19,
    }
).addTo(map);

// =========================================================================
// INFO BOX CONTROL — collapsible, toggle button always at bottom-right
// =========================================================================

// REPLACE the existing InfoBox definition with this:
var InfoBox = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd: function() {
        // Container: flex column, toggle on top → content below
        // Anchored at bottom-right, so when content is hidden the
        // button naturally drops to the corner.
        var container = L.DomUtil.create('div', 'leaflet-info-container');

        // Toggle button (always visible)
        var btn = L.DomUtil.create('button', 'leaflet-info-toggle', container);
        btn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
        btn.title     = 'Collapse info box';

        // Info box content
        var box = L.DomUtil.create('div', 'leaflet-info-box', container);
        box.innerHTML =
            '<h3><b>Drought Indicator Trend Analysis</b></h3>' +
            '<p>Each marker represents either a gage used for streamflow or ' +
            'groundwater indicators, or a regional analysis of precipitation ' +
            "drought indicator status. Click any point to view a graphical " +
            "representation of that gage/area\u2019s drought indicator status over time.</p>" +
            '<h4><b>This page and the linked graphics are drafts, ' +
            'and are intended for internal use only.</b></h4>';

        var isOpen = false;
        box.style.display = 'none';        // hide content on load
        btn.innerHTML     = '<i class="fa-solid fa-info"></i>';   // show info icon instead of chevron
        btn.title         = 'Expand info box';

        L.DomEvent.on(btn, 'click', function(e) {
            L.DomEvent.stopPropagation(e);
            isOpen = !isOpen;
            if (isOpen) {
                box.style.display = 'block';
                btn.innerHTML     = '<i class="fa-solid fa-chevron-down"></i>';
                btn.title         = 'Collapse info box';
            } else {
                box.style.display = 'none';
                btn.innerHTML     = '<i class="fa-solid fa-info"></i>';
                btn.title         = 'Expand info box';
            }
        });

        // Prevent click/scroll on the whole control from reaching the map
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);

        return container;
    },
});
new InfoBox().addTo(map);

// =========================================================================
// MARKER ICON FACTORIES
// =========================================================================

/**
 * Folium-style teardrop pin with a Font Awesome icon.
 * @param {string} faClass  - Full FA class string, e.g. 'fa-solid fa-water'
 * @param {string} bgColor  - CSS color string, e.g. '#00649B'
 */
function makePinIcon(faClass, color) {
    return L.divIcon({
        className: '',
        html: '<div class="pin-outer" style="--marker-color:' + color + ';">'
            +   '<div class="pin-body"></div>'
            +   '<i class="' + faClass + ' pin-icon"></i>'
            + '</div>',
        iconSize:    [34, 46],
        iconAnchor:  [17, 46],
        popupAnchor: [0, -48],
    });
}

function makePrecipIcon() {
    return L.divIcon({
        className: '',
        html: '<div class="precip-circle" style="--marker-color:' + CONFIG.colors.precip + ';">'
            +   '<i class="fa-solid fa-cloud-rain"></i>'
            + '</div>',
        iconSize:    [38, 38],
        iconAnchor:  [19, 19],
        popupAnchor: [0, -22],
    });
}

// =========================================================================
// POPUP HTML BUILDERS (match your Folium popup content)
// =========================================================================

function makeGWSFPopup(s) {
    var usgsLink = s.usgs_url
        ? ' &nbsp;<a href="' + s.usgs_url + '" target="_blank">(USGS Page)</a>'
        : '';
    return '<div class="dsh-popup">'
         + '<div class="dsh-popup-title">' + s.name + '</div>'
         + '<div class="dsh-popup-row"><b>Site ID:</b> '            + s.station_id     + '</div>'
         + '<div class="dsh-popup-row"><b>Drought Region(s):</b> '  + s.drought_region + '</div>'
         + '<div class="dsh-popup-row"><b>Site Type:</b> '          + s.site_type      + usgsLink + '</div>'
         + '<div class="dsh-popup-note">&#8595; Time series loading in panel at right</div>'
         + '</div>';
}

function makePrecipPopup(s) {
    return '<div class="dsh-popup">'
         + '<div class="dsh-popup-title">' + s.name + '</div>'
         + '<div class="dsh-popup-row">Calculated from daily PRISM gridded raster dataset.</div>'
         + '<div class="dsh-popup-note">&#8595; Time series loading in panel at right</div>'
         + '</div>';
}

// =========================================================================
// LAYER 1 — DROUGHT REGION POLYGONS + TEXT LABELS
// Matches: folium.GeoJson(gdf) + folium.DivIcon region labels
// =========================================================================

var droughtLayer = L.layerGroup();

L.geoJson(DROUGHT_REGIONS_GEOJSON, {
    style: {
        fillColor:   '#4a90d9',
        fillOpacity:  0.07,
        color:        '#000000',
        weight:        2,
        opacity:       0.80,
    },
}).addTo(droughtLayer);

// Region text labels at representative points (non-interactive)
REGION_LABELS.forEach(function(lbl) {
    L.marker([lbl.lat, lbl.lon], {
        icon: L.divIcon({
            className:  '',
            html:       '<span class="region-label">' + lbl.name + '</span>',
            iconAnchor: [50, 10],
        }),
        interactive:  false,
        keyboard:     false,
        zIndexOffset: -1000,
    }).addTo(droughtLayer);
});

droughtLayer.addTo(map);

// =========================================================================
// LAYERS 2 / 3 / 4 — STATION MARKER FEATURE GROUPS
// Matches: folium.FeatureGroup × 3 + folium.PolyLine (precip)
// =========================================================================

var gwLayer     = L.featureGroup();
var sfLayer     = L.featureGroup();
var precipLayer = L.featureGroup();

// Precipitation polylines drawn first (under the markers)
// Matches: folium.PolyLine(dash_array='1, 4', color='blue')
PRECIP_LINES.forEach(function(line) {
    L.polyline([line.from, line.to], {
        color:     '#0055aa',
        weight:     2,
        opacity:    0.60,
        dashArray: '4, 6',
    }).addTo(precipLayer);
});

var markersById = {};   // station_id -> { marker, tipText, tipOpts, selected }
var stationById = {};   // station_id -> station object
STATIONS.forEach(function(s) { stationById[s.station_id] = s; });

// Build all station markers
STATIONS.forEach(function(s) {
    var icon, popup, layer;

    if (s.type === 'groundwater') {
        icon  = makePinIcon('fa-solid fa-glass-water-droplet', CONFIG.colors.gw);
        popup = makeGWSFPopup(s);
        layer = gwLayer;
    } else if (s.type === 'streamflow') {
        icon  = makePinIcon('fa-solid fa-water', CONFIG.colors.sf);
        popup = makeGWSFPopup(s);
        layer = sfLayer;
    } else if (s.type === 'precipitation') {
        icon  = makePrecipIcon();
        popup = makePrecipPopup(s);
        layer = precipLayer;
    } else {
        return;
    }

    var marker = L.marker([s.lat, s.lon], { icon: icon });
    marker.bindPopup(popup, { maxWidth: 280 });

    var tipOpts = {
        direction: 'top',
        offset: L.point(0, s.type === 'precipitation' ? -22 : -48),
    };
    marker.bindTooltip(s.name, tipOpts);

    var rec = { marker: marker, tipText: s.name, tipOpts: tipOpts, selected: false };
    markersById[s.station_id] = rec;

    // Leaflet recreates the icon element when a layer is toggled off and on
    // in the layer control, so reapply the selected class each time
    marker.on('add', function() { applyMarkerState(rec); });

    marker.on('click', function() { toggleStation(s.station_id); });
    marker.addTo(layer);
});

gwLayer.addTo(map);
sfLayer.addTo(map);
precipLayer.addTo(map);

// =========================================================================
// LAYER CONTROL
// Matches: folium.LayerControl(position='topright', collapsed=False)
// HTML labels include Font Awesome icons matching the marker icons
// =========================================================================

var overlays = {};
overlays[
    '<i class="fa-solid fa-earth-americas"></i> Drought Regions'
] = droughtLayer;

overlays[
    '<span style="color:' + CONFIG.colors.gw + ';">'
  + '<i class="fa-solid fa-glass-water-droplet"></i>'
  + '</span> Groundwater Indicator Gages'
] = gwLayer;

overlays[
    '<span style="color:' + CONFIG.colors.sf + ';">'
  + '<i class="fa-solid fa-water"></i>'
  + '</span> Streamflow Indicator Gages'
] = sfLayer;

overlays[
    '<span style="color:' + CONFIG.colors.precip + ';">'
  + '<i class="fa-solid fa-cloud-rain"></i>'
  + '</span> Regional Precipitation Indicators'
] = precipLayer;

L.control.layers(null, overlays, {
    collapsed: false,
    position:  'topright',
}).addTo(map);

// =========================================================================
// PLOTLY CHART PANEL
// =========================================================================

var CHART_DIV = document.getElementById('plotly-chart');
var INFO_TEXT = document.getElementById('station-info-text');

var PLOTLY_CONFIG = {
    responsive:             true,
    displayModeBar:         true,
    scrollZoom:             false,
    modeBarButtonsToRemove: ['select2d', 'lasso2d'],
};

var TYPE_META = {
    groundwater:   { label: 'Groundwater',  color: CONFIG.colors.gw     },
    streamflow:    { label: 'Streamflow',    color: CONFIG.colors.sf     },
    precipitation: { label: 'Precipitation', color: CONFIG.colors.precip },
};

// Placeholder on initial load
function showPlaceholder() {
    INFO_TEXT.innerHTML = '&#8592; Click a station on the map to load its time series';
    Plotly.newPlot(CHART_DIV, [], {
        xaxis:  { visible: false },
        yaxis:  { visible: false },
        margin: { l: 20, r: 20, t: 20, b: 20 },
        annotations: [{
            text:      '&#8592; Click a station marker to load its drought indicator time series',
            xref:      'paper', yref: 'paper',
            x: 0.5,    y: 0.5,
            showarrow: false,
            font:      { size: 14, color: '#999999' },
        }],
    }, { responsive: true, displayModeBar: false });
}
showPlaceholder();

// Figures are fetched once, then reused from memory on repeat clicks
var figureCache = {};

// Most recently requested station; stale slow responses are discarded
var pendingStationId = null;

function renderFigure(stationId, stationName, stationType, fromHistory) {
    var meta = TYPE_META[stationType] || { label: stationType, color: '#333' };

    INFO_TEXT.innerHTML =
        '<span style="font-weight:bold;color:' + meta.color + ';">'
      + meta.label + ':</span> ' + stationName
      + '&nbsp;&nbsp;<span style="color:#aaa;font-size:11px;">(' + stationId + ')</span>'
      + '&nbsp;&nbsp;<span id="fig-loading-indicator"'
      + ' style="color:#aaa;font-size:11px;font-style:italic;">Loading&#8230;</span>';

    pendingStationId = stationId;

    if (figureCache[stationId]) {
        _plotFigure(figureCache[stationId]);
        return;
    }

    var url = FIGURES_BASE_URL + stationId.split('/').join('_') + '.json';

    fetch(url)
        .then(function(response) {
            if (!response.ok) {
                throw new Error('HTTP ' + response.status + ' for ' + url);
            }
            return response.json();
        })
        .then(function(figData) {
            figureCache[stationId] = figData;
            if (stationId === pendingStationId) {
                _plotFigure(figData);
            }
        })
        .catch(function(err) {
            console.error('Figure load failed:', err);
            if (stationId !== pendingStationId) return;
            INFO_TEXT.innerHTML =
                '<span style="color:#c0392b;">Could not load figure for '
              + stationId + ': ' + err.message + '</span>';
        });
}

function _plotFigure(figData) {
    var loadingEl = document.getElementById('fig-loading-indicator');
    if (loadingEl) loadingEl.remove();
    // newPlot (not react) so Reset Axes returns to the figure's own default range
    Plotly.newPlot(CHART_DIV, figData.data, figData.layout, PLOTLY_CONFIG);
}

// =========================================================================
// SELECTION STATE
// =========================================================================

var selectedId = null;

function applyMarkerState(rec) {
    var el = rec.marker.getElement();
    if (el) el.classList.toggle('marker-selected', !!rec.selected);
}

function setMarkerSelected(id, on) {
    var rec = markersById[id];
    if (!rec) return;
    rec.selected = on;
    applyMarkerState(rec);
    // Selected markers show no hover tooltip; restore it on deselect
    if (on) {
        rec.marker.unbindTooltip();
    } else {
        rec.marker.bindTooltip(rec.tipText, rec.tipOpts);
    }
}

function setListSelected(id, on) {
    document.querySelectorAll('.station-list-row').forEach(function(row) {
        if (row.dataset.id === id) row.classList.toggle('selected', on);
    });
}

function selectStation(id, fromHistory) {
    var s = stationById[id];
    if (!s || id === selectedId) return;

    if (selectedId) {
        setMarkerSelected(selectedId, false);
        setListSelected(selectedId, false);
    }
    selectedId = id;
    setMarkerSelected(id, true);
    setListSelected(id, true);

    if (!fromHistory) {
        history.pushState(null, '', '#' + encodeURIComponent(id));
    }
    renderFigure(s.station_id, s.name, s.type, true);
}

function clearSelection(fromHistory) {
    if (!selectedId) return;
    setMarkerSelected(selectedId, false);
    setListSelected(selectedId, false);
    selectedId = null;
    pendingStationId = null;   // discard any figure still downloading

    if (!fromHistory) {
        // Remove the #hash from the URL
        history.pushState(null, '', window.location.pathname + window.location.search);
    }
    showPlaceholder();
}

function toggleStation(id) {
    if (id === selectedId) clearSelection();
    else selectStation(id);
}

// Deep linking and back/forward: index.html#USGS-01399500
function loadFromHash() {
    var id = window.location.hash
        ? decodeURIComponent(window.location.hash.slice(1))
        : null;

    if (!id) { clearSelection(true); return; }

    var s = stationById[id];
    if (!s) return;

    var alreadySelected = (id === selectedId);
    selectStation(id, true);
    if (!alreadySelected) {
        map.setView([s.lat, s.lon], map.getZoom(), { animate: false });
    }
}

// =========================================================================
// PANEL TABS — Map / List
// =========================================================================

var stationListBuilt = false;

function switchTab(tab) {
    var mapDiv  = document.getElementById('leaflet-map');
    var listDiv = document.getElementById('station-list');
    var btnMap  = document.getElementById('tab-btn-map');
    var btnList = document.getElementById('tab-btn-list');

    if (tab === 'map') {
        mapDiv.style.display  = 'block';
        listDiv.style.display = 'none';
        btnMap.classList.add('active');
        btnList.classList.remove('active');
        // Leaflet must recalculate its container size after being hidden
        map.invalidateSize();
    } else {
        mapDiv.style.display  = 'none';
        listDiv.style.display = 'block';
        btnMap.classList.remove('active');
        btnList.classList.add('active');
        // Build list lazily on first open
        if (!stationListBuilt) {
            buildStationList();
            stationListBuilt = true;
        }
    }
}

function buildStationList() {
    var listDiv = document.getElementById('station-list');

    var sections = [
        {
            type:  'precipitation',
            label: 'Regional Precipitation Indicators',
            color: CONFIG.colors.precip,
            icon:  'fa-solid fa-cloud-rain',
        },
        {
            type:  'streamflow',
            label: 'Streamflow Gages',
            color: CONFIG.colors.sf,
            icon:  'fa-solid fa-water',
        },
        {
            type:  'groundwater',
            label: 'Groundwater Gages',
            color: CONFIG.colors.gw,
            icon:  'fa-solid fa-glass-water-droplet',
        },
    ];

    var html = '';

    sections.forEach(function(sec) {
        var group = STATIONS.filter(function(s) { return s.type === sec.type; });
        if (!group.length) return;

        html += '<div class="station-list-section">';

        // Section header with matching icon
        html += '<div class="station-list-header">'
              + '<i class="' + sec.icon + '" style="color:' + sec.color
              + ';margin-right:6px;"></i>' + sec.label + '</div>';

        html += '<table class="station-list-table">'
              + '<thead><tr>'
              + '<th style="width:38px;"></th>'
              + '<th>Name</th>'
              + '<th>ID</th>'
              + '<th>Drought Region</th>'
              + '</tr></thead><tbody>';

        group.forEach(function(s) {
            // Use data-* attributes — avoids all string-escaping issues
            // with apostrophes/special characters in station names
            html += '<tr class="station-list-row' + (s.station_id === selectedId ? ' selected' : '') + '"'
                  + ' data-id="'     + s.station_id     + '"'
                  + ' data-name="'   + s.name.replace(/"/g, '&quot;') + '"'
                  + ' data-type="'   + s.type           + '">'
                  // Icon button (purely visual — row click handles interaction)
                  + '<td><span class="list-icon-btn"'
                  + ' style="background-color:' + sec.color + ';">'
                  + '<i class="' + sec.icon + '"'
                  + ' style="color:white;font-size:11px;"></i>'
                  + '</span></td>'
                  + '<td>' + s.name + '</td>'
                  + '<td class="list-id-cell">' + s.station_id + '</td>'
                  + '<td class="list-region-cell">' + s.drought_region + '</td>'
                  + '</tr>';
        });

        html += '</tbody></table></div>';
    });

    listDiv.innerHTML = html;

    // Single delegated listener — handles all rows, no inline onclick needed
    listDiv.addEventListener('click', function(e) {
        var row = e.target.closest('.station-list-row');
        if (!row) return;
        toggleStation(row.dataset.id);   // was: renderFigure(row.dataset.id, ...)
    });
}
    
// =====================================================================
// RESPONSIVE HEIGHT
// Leaflet and Plotly both require explicit pixel heights on their
// container divs. This function measures actual rendered element heights
// (rather than approximating) and sets precise values after page load.
// It also handles window resize so the layout stays correct if the
// user resizes their browser.
// =====================================================================

function resizeContainers() {
    var headerEl   = document.getElementById('app-header');
    var footerEl   = document.getElementById('app-footer');
    var mapPanel   = document.getElementById('map-panel');
    var chartPanel = document.getElementById('chart-panel');
    var mapWrapper = document.getElementById('map-content-wrapper'); // ← was leaflet-map
    var chartDiv   = document.getElementById('plotly-chart');

    if (!mapWrapper || !chartDiv) return;

    var headerH       = headerEl ? headerEl.offsetHeight : 0;
    var footerH       = footerEl ? footerEl.offsetHeight : 0;
    var mainBodyStyle = window.getComputedStyle(document.getElementById('main-body'));
    var mainBodyPadV  = parseFloat(mainBodyStyle.paddingTop)
                      + parseFloat(mainBodyStyle.paddingBottom);

    var availableH = window.innerHeight - headerH - footerH - mainBodyPadV;

    function panelChromeHeight(panelEl, skipEl) {
        var style     = window.getComputedStyle(panelEl);
        var padV      = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
        var gap       = parseFloat(style.gap) || 8;
        var children  = Array.from(panelEl.children);
        var siblingsH = children.reduce(function(sum, child) {
            return child !== skipEl ? sum + child.offsetHeight : sum;
        }, 0);
        var gapsH = (children.length - 1) * gap;
        return padV + siblingsH + gapsH;
    }

    var mapH   = availableH - panelChromeHeight(mapPanel,   mapWrapper);
    var chartH = availableH - panelChromeHeight(chartPanel, chartDiv);

    mapWrapper.style.height = Math.max(mapH,   250) + 'px';
    chartDiv.style.height   = Math.max(chartH, 250) + 'px';

    if (typeof map !== 'undefined') {
        map.invalidateSize();
    }
    if (typeof Plotly !== 'undefined') {
        Plotly.Plots.resize(chartDiv);
    }
}

// Run once after all resources (including Leaflet tiles) have loaded,
// then again whenever the browser window is resized.
window.addEventListener('load', function() {
    resizeContainers();
    loadFromHash();
});
window.addEventListener('resize',     resizeContainers);
window.addEventListener('popstate',   loadFromHash);
window.addEventListener('hashchange', loadFromHash);