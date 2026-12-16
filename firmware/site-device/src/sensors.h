// Capteurs, bouton de panne et sorties (relais, barre de LED) de l'objet.
#pragma once

namespace sensors {

void begin();

// À appeler à chaque tour de loop() : lit le bouton de panne (anti-rebond) et bascule `simulatedFault`.
void pollFaultButton();

bool simulatedFault();

// Ensoleillement (W/m²) d'après la photorésistance.
float readIrradiance();

// Pertes du site (%) d'après le potentiomètre : 0 à DEMO_SITE_MAX_LOSS_PCT.
float readLossPercent();

// Production (W) : ensoleillement × facteur du site × (1 − pertes), bornée à la crête, divisée par 5
// quand la panne est active.
float readProduction();

// Température (°C) du DS18B20 ; false si la sonde ne répond pas.
bool readTemperature(float &celsius);

// Éclairement (lux) des photorésistances est et ouest du suiveur (bonus #59).
void readTrackerLight(double &eastLux, double &westLux);

// Oriente le servomoteur du suiveur : angle des panneaux de −60° (est) à +60° (ouest), 0 à plat.
void setTrackerAngle(int panelAngle);

// Relais 1 : charge de la batterie, relais 2 : injection réseau, barre de LED : niveau de batterie.
void applyOutputs(float batteryLevelPct, float batteryPowerW, float gridPowerW);

}  // namespace sensors
