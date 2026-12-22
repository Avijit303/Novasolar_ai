const test = require('node:test');
const assert = require('node:assert/strict');
const { estimatePvPower, summarizeForecast } = require('../assets/js/solar-forecast.js');

test('zero irradiance returns zero PV power', () => {
  assert.equal(estimatePvPower(5, 0, 25), 0);
});

test('invalid capacity returns zero PV power', () => {
  assert.equal(estimatePvPower(-5, 800, 25), 0);
});

test('estimate uses irradiance, temperature coefficient, and efficiency', () => {
  assert.equal(estimatePvPower(5, 1000, 25).toFixed(3), '4.300');
  assert.equal(estimatePvPower(5, 1000, 45).toFixed(3), '3.956');
});

test('summary aggregates the next 24 hourly points', () => {
  const now = new Date();
  const times = Array.from({ length: 24 }, (_, index) =>
    new Date(now.getTime() + index * 3600000).toISOString().slice(0, 16)
  );
  const result = {
    place: { name: 'Test Location' },
    weather: {
      timezone: 'UTC',
      hourly: {
        time: times,
        shortwave_radiation: Array(24).fill(1000),
        temperature_2m: Array(24).fill(25),
        cloud_cover: Array(24).fill(10),
        wind_speed_10m: Array(24).fill(5)
      }
    }
  };
  const summary = summarizeForecast(result, 5);
  assert.equal(summary.peak.pvKw.toFixed(3), '4.300');
  assert.equal(summary.next24Energy.toFixed(1), '103.2');
  assert.equal(summary.next24Radiation.toFixed(1), '24.0');
});
