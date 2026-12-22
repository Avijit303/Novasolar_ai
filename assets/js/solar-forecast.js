(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NovaSolarForecast = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function estimatePvPower(capacityKw, ghiWm2, temperatureC, options = {}) {
    if (!Number.isFinite(capacityKw) || capacityKw <= 0) return 0;
    if (!Number.isFinite(ghiWm2) || ghiWm2 <= 0) return 0;
    const temperatureCoefficient = options.temperatureCoefficient ?? -0.004;
    const systemEfficiency = options.systemEfficiency ?? 0.86;
    const temperature = Number.isFinite(temperatureC) ? temperatureC : 25;
    const irradianceRatio = ghiWm2 / 1000;
    const temperatureFactor = 1 + temperatureCoefficient * (temperature - 25);
    return Math.max(0, capacityKw * irradianceRatio * temperatureFactor * systemEfficiency);
  }

  async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Forecast request failed (${response.status})`);
    return response.json();
  }

  async function geocodeLocation(location) {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=en&format=json`;
    const data = await fetchJson(url);
    if (!data.results || data.results.length === 0) throw new Error('Location not found');
    const result = data.results[0];
    return {
      latitude: result.latitude,
      longitude: result.longitude,
      name: [result.name, result.admin1, result.country].filter(Boolean).join(', ')
    };
  }

  async function fetchSolarForecast(location) {
    const place = typeof location === 'string'
      ? await geocodeLocation(location)
      : location;
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: place.latitude,
      longitude: place.longitude,
      hourly: 'shortwave_radiation,temperature_2m,cloud_cover,wind_speed_10m',
      forecast_days: '7',
      timezone: 'auto'
    }).toString();
    const data = await fetchJson(url.toString());
    return { place, weather: data };
  }

  function summarizeForecast(result, capacityKw) {
    const hourly = result.weather.hourly;
    if (!hourly || !hourly.time) throw new Error('Weather provider returned no hourly forecast');
    const now = Date.now();
    const points = hourly.time.map((time, index) => {
      const timestamp = new Date(time);
      const ghi = Number(hourly.shortwave_radiation[index]) || 0;
      const temperature = Number(hourly.temperature_2m[index]);
      return {
        time: timestamp,
        ghi,
        temperature,
        cloudCover: Number(hourly.cloud_cover[index]),
        windSpeed: Number(hourly.wind_speed_10m[index]),
        pvKw: estimatePvPower(capacityKw, ghi, temperature)
      };
    }).filter(point => point.time.getTime() >= now - 3600000).slice(0, 168);

    const first24 = points.slice(0, 24);
    const peak = points.reduce((best, point) => point.pvKw > best.pvKw ? point : best, points[0] || { pvKw: 0 });
    const next24Energy = first24.reduce((sum, point) => sum + point.pvKw, 0);
    const next24Radiation = first24.reduce((sum, point) => sum + point.ghi / 1000, 0);
    return { points, peak, next24Energy, next24Radiation };
  }

  function initDashboard() {
    const locationInput = document.getElementById('forecast-location');
    const capacityInput = document.getElementById('forecast-capacity');
    const runButton = document.getElementById('forecast-run');
    if (!locationInput || !capacityInput || !runButton) return;

    runButton.addEventListener('click', async () => {
      const location = locationInput.value.trim();
      const capacity = Number(capacityInput.value);
      if (!location) {
        document.getElementById('forecast-source').textContent = 'Enter a location.';
        return;
      }
      if (!Number.isFinite(capacity) || capacity <= 0) {
        document.getElementById('forecast-source').textContent = 'Enter a valid PV capacity.';
        return;
      }

      runButton.disabled = true;
      runButton.textContent = 'Loading...';
      document.getElementById('forecast-source').textContent = 'Contacting Open-Meteo...';
      try {
        const result = await fetchSolarForecast(location);
        const summary = summarizeForecast(result, capacity);
        renderForecast(result, summary);
      } catch (error) {
        document.getElementById('forecast-source').textContent = `Unable to load forecast: ${error.message}`;
      } finally {
        runButton.disabled = false;
        runButton.textContent = 'Get Live Forecast';
      }
    });
  }

  function renderForecast(result, summary) {
    const source = document.getElementById('forecast-source');
    const chart = document.getElementById('forecast-chart');
    source.textContent = `Real forecast for ${result.place.name} · ${result.weather.timezone || 'Local timezone'} · Open-Meteo`;
    document.getElementById('forecast-peak').textContent = `${summary.peak.pvKw.toFixed(2)} kW`;
    document.getElementById('forecast-tomorrow').textContent = `${summary.next24Energy.toFixed(1)} kWh`;
    document.getElementById('forecast-radiation').textContent = `${summary.next24Radiation.toFixed(1)} kWh/m²`;
    document.getElementById('forecast-updated').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const points = summary.points.slice(0, 48);
    const maxPower = Math.max(...points.map(point => point.pvKw), 0.1);
    chart.innerHTML = points.map(point => {
      const height = Math.max(2, (point.pvKw / maxPower) * 210);
      const label = `${point.time.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}: ${point.pvKw.toFixed(2)} kW`;
      return `<div class="forecast-bar" style="height:${height}px" data-label="${label.replaceAll('"', '&quot;')}"></div>`;
    }).join('');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initDashboard);
    } else {
      initDashboard();
    }
  }

  return { estimatePvPower, geocodeLocation, fetchSolarForecast, summarizeForecast };
});
