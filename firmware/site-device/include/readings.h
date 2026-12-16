// Conversion des lectures brutes des capteurs en grandeurs physiques.
// Fonctions pures, sans Arduino : elles sont aussi compilées sur le poste par le test de format.
#pragma once

#include <cmath>

#include "config.h"

inline float clampFloat(float value, float low, float high) {
  if (value < low) return low;
  if (value > high) return high;
  return value;
}

// Photorésistance : la tension de AO monte quand il fait sombre (LDR en série avec 10 kΩ côté VCC).
// On remonte à la résistance du LDR, puis à l'éclairement (loi du module Wokwi), puis à des W/m².
inline float irradianceFromRaw(int raw) {
  const float volts = clampFloat(static_cast<float>(raw), 0.0f, ADC_MAX_RAW) / ADC_MAX_RAW * ADC_REFERENCE_V;
  if (volts >= ADC_REFERENCE_V - 0.001f) return 0.0f;  // résistance quasi infinie : obscurité
  if (volts <= 0.001f) return IRRADIANCE_MAX_W_M2;     // résistance quasi nulle : éblouissement
  const float ldrOhm = LDR_SERIES_OHM * volts / (ADC_REFERENCE_V - volts);
  const float lux = std::pow(LDR_RL10_OHM * std::pow(10.0f, LDR_GAMMA) / ldrOhm, 1.0f / LDR_GAMMA);
  if (!std::isfinite(lux)) return IRRADIANCE_MAX_W_M2;
  return clampFloat(lux / LUX_PER_W_M2, 0.0f, IRRADIANCE_MAX_W_M2);
}

// Éclairement (lux) d'une photorésistance du suiveur, même montage et même loi que ci-dessus. 0 dans
// l'obscurité ; borné à l'éclairement correspondant à IRRADIANCE_MAX_W_M2.
inline float luxFromRaw(int raw) {
  const float maxLux = IRRADIANCE_MAX_W_M2 * LUX_PER_W_M2;
  const float volts = clampFloat(static_cast<float>(raw), 0.0f, ADC_MAX_RAW) / ADC_MAX_RAW * ADC_REFERENCE_V;
  if (volts >= ADC_REFERENCE_V - 0.001f) return 0.0f;
  if (volts <= 0.001f) return maxLux;
  const float ldrOhm = LDR_SERIES_OHM * volts / (ADC_REFERENCE_V - volts);
  const float lux = std::pow(LDR_RL10_OHM * std::pow(10.0f, LDR_GAMMA) / ldrOhm, 1.0f / LDR_GAMMA);
  if (!std::isfinite(lux)) return maxLux;
  return clampFloat(lux, 0.0f, maxLux);
}

// Angle des panneaux (−60° à +60°) -> durée d'impulsion du servomoteur (µs) : panneaux à plat = 90°.
inline float servoPulseUs(int panelAngle) {
  const float servoDegrees = clampFloat(90.0f + static_cast<float>(panelAngle), 0.0f, 180.0f);
  return SERVO_MIN_PULSE_US + servoDegrees / 180.0f * (SERVO_MAX_PULSE_US - SERVO_MIN_PULSE_US);
}

// Potentiomètre : pertes du site (encrassement, ombrage), de 0 % (aucune perte) à DEMO_SITE_MAX_LOSS_PCT.
inline float lossPercentFromRaw(int raw) {
  const float ratio = clampFloat(static_cast<float>(raw), 0.0f, ADC_MAX_RAW) / ADC_MAX_RAW;
  return ratio * static_cast<float>(DEMO_SITE_MAX_LOSS_PCT);
}

// Production du site (W) : l'ensoleillement la fixe (DEMO_SITE_PRODUCTION_FACTOR W par W/m², soit la
// puissance crête à 1 000 W/m²), réduite des pertes, bornée de 0 à la puissance crête ; la panne simulée
// la divise ensuite (D041).
inline float productionFrom(float irradiance, float lossPercent, bool simulatedFault) {
  const float watts = irradiance * DEMO_SITE_PRODUCTION_FACTOR * (1.0f - lossPercent / 100.0f);
  const float bounded = clampFloat(watts, 0.0f, static_cast<float>(DEMO_SITE_PEAK_POWER_W));
  return simulatedFault ? bounded / FAULT_PRODUCTION_DIVISOR : bounded;
}
