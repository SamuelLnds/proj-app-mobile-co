// Suiveur des panneaux (bonus #59, D038) : algorithme de la section 8 de docs/conception/02-uml.md,
// lecture de la commande d'orientation et message `TrackerState`. Aucune entrée-sortie ni Arduino : le
// fichier est aussi compilé sur le poste par les tests, qui le comparent à l'implémentation de référence
// du simulateur (tools/simulator/src/device/tracker.ts) et aux schémas Zod de @solar/contracts.
#pragma once

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "config.h"
#include "messages.h"
#include "setpoint.h"

enum class TrackerMode { Tracking, Stow };

inline const char *trackerModeName(TrackerMode mode) {
  return mode == TrackerMode::Stow ? "stow" : "tracking";
}

inline bool parseTrackerMode(const char *text, TrackerMode &mode) {
  if (std::strcmp(text, "tracking") == 0) {
    mode = TrackerMode::Tracking;
    return true;
  }
  if (std::strcmp(text, "stow") == 0) {
    mode = TrackerMode::Stow;
    return true;
  }
  return false;
}

// Angle suivant (degrés entiers) après un tick, d'après l'éclairement des photorésistances est et ouest.
inline int nextTrackerAngle(int angle, TrackerMode mode, double eastLux, double westLux) {
  if (mode == TrackerMode::Stow) return TRACKER_STOW_ANGLE_DEG;
  const double total = eastLux + westLux;
  if (!(total > 0.0)) return angle;  // nuit : rien ne bouge
  const double difference = (westLux - eastLux) / total;
  int next = angle;
  if (difference > TRACKER_LIGHT_DEADBAND) next += TRACKER_STEP_DEG;
  else if (difference < -TRACKER_LIGHT_DEADBAND) next -= TRACKER_STEP_DEG;
  if (next > TRACKER_MAX_ANGLE_DEG) next = TRACKER_MAX_ANGLE_DEG;
  if (next < -TRACKER_MAX_ANGLE_DEG) next = -TRACKER_MAX_ANGLE_DEG;
  return next;
}

// Commande d'orientation lue : valide (tous les champs respectent `TrackerCommandSchema`) ou ignorée.
// Contrairement à une consigne, une commande invalide n'a pas de réponse : elle finit en `no_response`.
struct ParsedTrackerCommand {
  bool valid;
  char id[UUID_LENGTH + 1];
  TrackerMode mode;
};

// Lit un `TrackerCommand` dans `payload` (`length` octets, sans zéro final obligatoire), avec l'analyseur
// minimal de setpoint.h (D032).
inline ParsedTrackerCommand parseTrackerCommand(const char *payload, size_t length) {
  using namespace setpoint_detail;
  ParsedTrackerCommand result = {false, "", TrackerMode::Tracking};
  if (payload == nullptr) return result;

  enum Kind { KindMissing, KindString, KindNumber, KindOther };
  struct Field {
    Kind kind = KindMissing;
    char text[TEXT_CAPACITY] = "";
    bool overflow = false;
    double number = 0.0;
  };
  Field version, id, mode, issuedAt;

  Reader r{payload, payload + length};
  r.skipSpace();
  if (!r.consume('{')) return result;
  r.skipSpace();
  if (!r.consume('}')) {
    while (true) {
      r.skipSpace();
      char key[TEXT_CAPACITY];
      bool keyOverflow;
      if (!readString(r, key, sizeof(key), keyOverflow)) return result;
      r.skipSpace();
      if (!r.consume(':')) return result;
      r.skipSpace();
      if (r.atEnd()) return result;

      Field *target = nullptr;
      if (!keyOverflow) {
        if (std::strcmp(key, "v") == 0) target = &version;
        else if (std::strcmp(key, "id") == 0) target = &id;
        else if (std::strcmp(key, "mode") == 0) target = &mode;
        else if (std::strcmp(key, "issuedAt") == 0) target = &issuedAt;
      }
      if (target == nullptr) {
        if (!skipValue(r, 0)) return result;
      } else if (*r.p == '"') {
        target->kind = KindString;
        target->overflow = false;
        if (!readString(r, target->text, sizeof(target->text), target->overflow)) return result;
      } else if (*r.p == '-' || (*r.p >= '0' && *r.p <= '9')) {
        target->kind = KindNumber;
        if (!readNumber(r, target->number)) return result;
      } else {
        target->kind = KindOther;  // null, booléen, objet ou tableau : jamais valide pour ces champs
        if (!skipValue(r, 0)) return result;
      }

      r.skipSpace();
      if (r.consume(',')) continue;
      if (r.consume('}')) break;
      return result;
    }
  }
  r.skipSpace();
  if (!r.atEnd()) return result;  // texte après l'objet

  if (version.kind != KindNumber || version.number != MESSAGE_VERSION) return result;
  if (id.kind != KindString || id.overflow || !isUuid(id.text)) return result;
  if (mode.kind != KindString || mode.overflow || !parseTrackerMode(mode.text, result.mode)) return result;
  if (issuedAt.kind != KindString || issuedAt.overflow || !isIsoUtc(issuedAt.text)) return result;

  std::memcpy(result.id, id.text, UUID_LENGTH + 1);
  result.valid = true;
  return result;
}

// État du suiveur à publier (message `TrackerState`, hors horodatage).
struct TrackerStateToPublish {
  char commandId[UUID_LENGTH + 1];  // chaîne vide : aucune commande reçue (JSON `null`)
  TrackerMode mode;
  int angle;
};

// Message TrackerState. Renvoie false si une valeur sort du schéma ou si l'heure est invalide.
inline bool formatTrackerState(char *out, size_t size, int64_t epochSeconds, const TrackerStateToPublish &state) {
  const bool hasId = state.commandId[0] != '\0';
  if (hasId && !isUuid(state.commandId)) return false;
  if (state.angle < -TRACKER_MAX_ANGLE_DEG || state.angle > TRACKER_MAX_ANGLE_DEG) return false;

  char timestamp[ISO_TIMESTAMP_SIZE];
  if (!formatIsoTimestamp(epochSeconds, timestamp, sizeof(timestamp))) return false;

  char id[UUID_LENGTH + 3] = "null";
  if (hasId) std::snprintf(id, sizeof(id), "\"%s\"", state.commandId);

  const int written =
      std::snprintf(out, size, "{\"v\":%d,\"commandId\":%s,\"mode\":\"%s\",\"angle\":%d,\"timestamp\":\"%s\"}",
                    MESSAGE_VERSION, id, trackerModeName(state.mode), state.angle, timestamp);
  return written > 0 && static_cast<size_t>(written) < size;
}

// Suiveur : mode, commande en vigueur, angle et dernier angle signalé. Même rôle que la classe `Tracker`
// du simulateur. Un état est à publier au démarrage, après une commande et après un écart d'au moins
// TRACKER_REPORT_STEP_DEG ; il le reste tant que `markPublished` n'a pas été appelé.
class Tracker {
 public:
  TrackerMode mode() const { return mode_; }
  int angle() const { return angle_; }
  bool publishPending() const { return publishPending_; }
  void markPublished() { publishPending_ = false; }

  TrackerStateToPublish state() const {
    TrackerStateToPublish state = {};
    std::memcpy(state.commandId, commandId_, sizeof(commandId_));
    state.mode = mode_;
    state.angle = angle_;
    return state;
  }

  // Adopte une commande valide et applique aussitôt l'angle (0° en position de sécurité).
  void receiveCommand(const ParsedTrackerCommand &command) {
    mode_ = command.mode;
    std::memcpy(commandId_, command.id, sizeof(commandId_));
    if (mode_ == TrackerMode::Stow) angle_ = TRACKER_STOW_ANGLE_DEG;
    lastReported_ = angle_;
    publishPending_ = true;
  }

  // Un tick : nouvel angle ; renvoie true si un état est à publier.
  bool tick(double eastLux, double westLux) {
    angle_ = nextTrackerAngle(angle_, mode_, eastLux, westLux);
    if (std::abs(angle_ - lastReported_) >= TRACKER_REPORT_STEP_DEG) {
      lastReported_ = angle_;
      publishPending_ = true;
    }
    return publishPending_;
  }

 private:
  TrackerMode mode_ = TrackerMode::Tracking;
  char commandId_[UUID_LENGTH + 1] = "";
  int angle_ = TRACKER_STOW_ANGLE_DEG;
  int lastReported_ = TRACKER_STOW_ANGLE_DEG;
  bool publishPending_ = true;
};
