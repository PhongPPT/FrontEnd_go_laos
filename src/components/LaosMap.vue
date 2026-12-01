<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import api from '../services/api'

const isLayerMenuOpen = ref(false)

// Fix missing marker icons in Leaflet when using Webpack/Vite
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png'
import iconUrl from 'leaflet/dist/images/marker-icon.png'
import shadowUrl from 'leaflet/dist/images/marker-shadow.png'

delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl,
  iconUrl,
  shadowUrl,
})

const mapContainer = ref(null)
const map = ref(null)
const isTileLoading = ref(true)
const tileError = ref(false)
const isLoadingProvinces = ref(false)
const provinceLoadError = ref(false)
const provinceMarkers = L.layerGroup()

const props = defineProps({
  selectedGeo: {
    type: Object,
    default: null
  }
})

let activeMarker = null

const currentTile = ref('osm')
const tiles = {
  osm: {
    name: 'Standard',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors',
    icon: '🗺️'
  },
  satellite: {
    name: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
    icon: '🛰️'
  },
  terrain: {
    name: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)',
    icon: '⛰️'
  }
}

let activeTileLayer = null

const isValidCoordinate = (lat, lng) => (
  Number.isFinite(Number(lat))
  && Number.isFinite(Number(lng))
  && Number(lat) >= -90
  && Number(lat) <= 90
  && Number(lng) >= -180
  && Number(lng) <= 180
)

const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  "'": '&#39;',
  '"': '&quot;',
}[character]))

const changeTile = (tileKey) => {
  if (!map.value || !tiles[tileKey]) return

  if (activeTileLayer) {
    map.value.removeLayer(activeTileLayer)
  }
  currentTile.value = tileKey
  isLayerMenuOpen.value = false
  isTileLoading.value = true
  tileError.value = false
  const tileConfig = tiles[tileKey]
  activeTileLayer = L.tileLayer(tileConfig.url, {
    maxZoom: 19,
    attribution: tileConfig.attribution,
    updateWhenIdle: true,
    keepBuffer: 2,
  })
  activeTileLayer.on('load', () => {
    isTileLoading.value = false
  })
  activeTileLayer.on('tileerror', () => {
    isTileLoading.value = false
    tileError.value = true
  })
  activeTileLayer.addTo(map.value)
}

const retryTileLayer = () => changeTile(currentTile.value)

const createPopupHTML = (title, subtitle, typeStr, lat, lng) => `
  <div class="custom-popup-content flex flex-col items-center p-3 font-sans min-w-[150px]">
    <h3 class="font-bold text-xl text-slate-800 mb-1 text-center w-full">${escapeHtml(title)}</h3>
    ${subtitle ? `<p class="text-sm text-slate-500 m-0 mb-3 text-center w-full">${escapeHtml(subtitle)}</p>` : ''}
    <div class="mb-4">
      <span class="inline-flex items-center justify-center px-3 py-1 text-sm font-medium text-blue-600 bg-blue-50 rounded-lg">
        ${typeStr}
      </span>
    </div>
    <div class="text-[11px] text-slate-400 font-mono text-center w-full border-t border-slate-100 pt-3">
      [ ${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)} ]
    </div>
  </div>
`

const loadProvinceMarkers = async () => {
  if (!map.value) return

  isLoadingProvinces.value = true
  provinceLoadError.value = false
  provinceMarkers.clearLayers()

  try {
    const response = await api.get('/provinces', { params: { limit: 100 } })
    const provinces = response.data?.data?.list_data ?? []

    provinces
      .filter((province) => isValidCoordinate(province.lat, province.lng))
      .forEach((province) => {
        const marker = L.marker([Number(province.lat), Number(province.lng)])
        marker.bindPopup(createPopupHTML(
          province.name || 'ທີ່ຕັ້ງ',
          province.name_en || '',
          'ແຂວງ',
          province.lat,
          province.lng,
        ), {
          className: 'modern-popup',
          closeButton: true,
          minWidth: 200,
        })
        provinceMarkers.addLayer(marker)
      })
  } catch (error) {
    console.error('Unable to load province markers:', error)
    provinceLoadError.value = true
  } finally {
    isLoadingProvinces.value = false
  }
}

watch(() => props.selectedGeo, (newGeo) => {
  if (newGeo && newGeo.lat && newGeo.lng && map.value) {
    let zoomLevel = 8 // Default for province
    let geoTypeStr = 'ແຂວງ'
    
    if (newGeo.type === 'district') {
      zoomLevel = 13
      geoTypeStr = 'ເມືອງ'
    } else if (newGeo.type === 'village') {
      zoomLevel = 17
      geoTypeStr = 'ບ້ານ'
    }

    // Satellite imagery does not draw road names or vector road lines. Switch
    // to the OpenStreetMap standard layer for district and village selection.
    if (newGeo.type === 'district' || newGeo.type === 'village') {
      if (currentTile.value !== 'osm') changeTile('osm')
    }
    
    // Zoom map
    map.value.flyTo([newGeo.lat, newGeo.lng], zoomLevel, {
      duration: 1.5,
      easeLinearity: 0.25
    })
    
    // Remove previous active marker if exists
    if (activeMarker) {
      map.value.removeLayer(activeMarker)
    }
    
    // Add new marker
    activeMarker = L.marker([newGeo.lat, newGeo.lng]).addTo(map.value)
    
    // Bind popup and open it
    const title = newGeo.name || newGeo.name_la || 'ທີ່ຕັ້ງ'
    const subtitle = newGeo.name_en || ''
    
    activeMarker.bindPopup(createPopupHTML(title, subtitle, geoTypeStr, newGeo.lat, newGeo.lng), {
      className: 'modern-popup',
      closeButton: true,
      minWidth: 200
    }).openPopup()
  }
}, { deep: true })

onMounted(() => {
  // Initialize map
  map.value = L.map(mapContainer.value, {
    zoomControl: false // We can add custom zoom control if needed, or leave default
  }).setView([18.5, 103.5], 6)

  // Add default zoom control to bottom right
  L.control.zoom({ position: 'bottomright' }).addTo(map.value)

  // Add initial tile layer
  changeTile('osm')

  provinceMarkers.addTo(map.value)
  loadProvinceMarkers()

  // Leaflet can calculate an incorrect viewport while Vue is animating a
  // component into view. Recalculate after the browser has painted it.
  nextTick(() => {
    requestAnimationFrame(() => map.value?.invalidateSize())
  })
})
</script>

<template>
  <section class="w-full max-w-[1200px] mt-8 px-6 animate-slide-up relative z-10" style="animation-delay: 0.2s;">
    <div class="mb-6 flex justify-between items-end">
      <div>
        <h2 class="text-2xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
          <span class="text-3xl">🗺️</span>
          ສຳຫຼວດແຂວງຕ່າງໆ ຂອງປະເທດລາວ
        </h2>
        <p class="text-slate-500 dark:text-slate-400 mt-1">     ແຜນທີ່ເປັນ version ຟຮີ ແລະ ມີຂໍ້ຈຳກັດຫຼາຍ ແຕ່ຂໍ້ມູນ Longitude ແລະ Latitude ຂອງ(ບ້ານ, ເມືອງ, ແຂວງ) ເປັນຂໍ້ມູນທີ່ຖືກຕ້ອງ</p>
      </div>
    </div>

    <!-- Map Card -->
    <div class="bg-white dark:bg-slate-800/80 rounded-2xl shadow-xl shadow-black/5 dark:shadow-black/20 border border-slate-200 dark:border-slate-700/50 p-2 overflow-hidden backdrop-blur-sm transition-colors duration-300 relative">
      
      <!-- Map Type Switcher -->
      <div class="absolute top-6 left-6 z-[1000]" @click.stop>
        <!-- Toggle Button -->
        <button 
          type="button"
          @click="isLayerMenuOpen = !isLayerMenuOpen"
          class="bg-white/90 dark:bg-slate-800/90 backdrop-blur-md p-2 rounded-xl shadow-lg border border-slate-200/50 dark:border-slate-700/50 text-slate-700 dark:text-slate-300 hover:text-blue-500 dark:hover:text-blue-400 transition-colors flex items-center justify-center w-10 h-10"
          title="Change Map Style"
          :aria-expanded="isLayerMenuOpen"
          aria-label="Change map style"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>
        </button>

        <!-- Menu Options -->
        <div 
          v-if="isLayerMenuOpen"
          class="absolute left-0 top-12 z-[1001] min-w-40 bg-white/95 dark:bg-slate-800/95 backdrop-blur-md p-1.5 rounded-xl shadow-xl border border-slate-200/50 dark:border-slate-700/50 flex flex-col gap-1"
          @click.stop
        >
          <button 
            v-for="(config, key) in tiles" 
            :key="key"
            type="button"
            @click="changeTile(key)"
            class="px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-all duration-200"
            :class="currentTile === key 
              ? 'bg-blue-500 text-white shadow-md' 
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'"
          >
            <span class="text-lg leading-none">{{ config.icon }}</span>
            {{ config.name }}
          </button>
        </div>
      </div>

      <div 
        ref="mapContainer" 
        class="w-full h-[550px] rounded-xl z-0 font-sans"
      ></div>

      <div v-if="isTileLoading" class="pointer-events-none absolute inset-2 z-[350] grid place-items-center rounded-xl bg-white/30 backdrop-blur-[1px] dark:bg-slate-950/20">
        <div class="flex items-center gap-2 rounded-full bg-white/90 px-4 py-2 text-sm font-medium text-slate-600 shadow-lg dark:bg-slate-800/90 dark:text-slate-200">
          <span class="h-4 w-4 animate-spin rounded-full border-2 border-blue-500 border-t-transparent"></span>
          ກຳລັງໂຫຼດແຜນທີ່...
        </div>
      </div>

      <div v-if="tileError" class="absolute inset-2 z-[500] grid place-items-center rounded-xl bg-slate-900/20 p-6 backdrop-blur-[2px]">
        <div class="max-w-sm rounded-2xl bg-white p-5 text-center shadow-2xl dark:bg-slate-800">
          <p class="text-lg font-bold text-slate-800 dark:text-slate-100">ບໍ່ສາມາດໂຫຼດແຜນທີ່</p>
          <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">ກະລຸນາກວດເບິ່ງ Internet ຫຼື ລອງເລືອກຮູບແບບແຜນທີ່ອື່ນ</p>
          <button type="button" class="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700" @click="retryTileLayer">
            ໂຫຼດໃໝ່
          </button>
        </div>
      </div>

      <div v-if="isLoadingProvinces || provinceLoadError" class="absolute bottom-6 left-6 z-[500] rounded-lg bg-white/90 px-3 py-2 text-sm font-medium text-slate-700 shadow-lg backdrop-blur dark:bg-slate-800/90 dark:text-slate-200">
        <span v-if="isLoadingProvinces">ກຳລັງໂຫຼດຂໍ້ມູນແຂວງ...</span>
        <button v-else type="button" class="text-red-600 underline decoration-red-300 underline-offset-2 dark:text-red-300" @click="loadProvinceMarkers">
          ບໍ່ສາມາດໂຫຼດຂໍ້ມູນແຂວງ. ກົດເພື່ອລອງໃໝ່
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* Ensure map controls stay under our theme toggles and tooltips */
:deep(.leaflet-control-container) {
  z-index: 400 !important;
}

:deep(.leaflet-pane) {
  z-index: 200 !important;
}

:deep(.leaflet-top),
:deep(.leaflet-bottom) {
  z-index: 400 !important;
}

/* Modern Popup Styles */
:deep(.modern-popup .leaflet-popup-content-wrapper) {
  background: white;
  border-radius: 16px;
  box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1);
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(0,0,0,0.05);
}

:deep(.modern-popup .leaflet-popup-content) {
  margin: 0;
  line-height: 1.5;
}

:deep(.modern-popup .leaflet-popup-tip) {
  background: white;
  box-shadow: 2px 2px 5px rgba(0,0,0,0.05);
}

:deep(.modern-popup .leaflet-popup-close-button) {
  color: #94a3b8;
  padding: 8px 8px 0 0;
  width: 24px;
  height: 24px;
  font-size: 20px;
  transition: color 0.2s;
}

:deep(.modern-popup .leaflet-popup-close-button:hover) {
  color: #334155;
  background: transparent;
}
</style>
