// Programme de poste (pas pour l'ESP32) : suiveur des panneaux du firmware (include/tracker.h, bonus #59).
//   grid    : une ligne « mode angle est ouest suivant » par entrée d'une grille (comparée au simulateur) ;
//   parse   : lit des messages `TrackerCommand` sur l'entrée standard, un par ligne, et affiche
//             « valid <id> <mode> » ou « ignored » (comparé à TrackerCommandSchema) ;
//   state   : messages `TrackerState` produits pour quelques états (validés par TrackerStateSchema) ;
//   stow    : suiveur orienté vers l'est, puis commande de position de sécurité : état publié.
// Le test est tools/simulator/tests/firmware-tracker.test.ts.
#include <cstdio>
#include <cstring>

#include "tracker.h"

namespace {

constexpr int64_t EPOCH = 1795774560;  // 2026-11-27T10:16:00Z

void grid() {
  const int angles[] = {-60, -59, -30, -1, 0, 1, 30, 59, 60};
  const double lights[] = {0.0, 0.001, 100.0, 475.0, 500.0, 525.0, 526.3, 1000.0, 47500.0, 52500.0, 100000.0};
  const TrackerMode modes[] = {TrackerMode::Tracking, TrackerMode::Stow};
  for (TrackerMode mode : modes) {
    for (int angle : angles) {
      for (double east : lights) {
        for (double west : lights) {
          std::printf("%s %d %.17g %.17g %d\n", trackerModeName(mode), angle, east, west,
                      nextTrackerAngle(angle, mode, east, west));
        }
      }
    }
  }
}

void parse() {
  static char line[2048];
  while (std::fgets(line, sizeof(line), stdin) != nullptr) {
    size_t length = std::strlen(line);
    while (length > 0 && (line[length - 1] == '\n' || line[length - 1] == '\r')) length--;
    const ParsedTrackerCommand command = parseTrackerCommand(line, length);
    if (command.valid) std::printf("valid %s %s\n", command.id, trackerModeName(command.mode));
    else std::printf("ignored\n");
  }
}

void printState(const TrackerStateToPublish &state) {
  char payload[MESSAGE_BUFFER_SIZE];
  if (formatTrackerState(payload, sizeof(payload), EPOCH, state)) std::printf("%s\n", payload);
  else std::printf("refused\n");
}

void states() {
  TrackerStateToPublish state = {};
  state.mode = TrackerMode::Tracking;
  state.angle = -35;
  printState(state);  // aucune commande reçue : commandId null
  std::strcpy(state.commandId, "6d2b0f8a-3c4e-4b7a-9f1d-8e2c5a7b9d10");
  state.mode = TrackerMode::Stow;
  state.angle = 0;
  printState(state);
  state.angle = 60;
  printState(state);
  state.angle = 61;  // hors bornes : refusé
  printState(state);
}

void stow() {
  Tracker tracker;
  tracker.markPublished();
  for (int i = 0; i < 20; i++) tracker.tick(60000.0, 40000.0);  // soleil à l'est
  std::printf("angle %d pending %d\n", tracker.angle(), tracker.publishPending() ? 1 : 0);
  tracker.markPublished();
  const char *message =
      "{\"v\":1,\"id\":\"6d2b0f8a-3c4e-4b7a-9f1d-8e2c5a7b9d10\",\"mode\":\"stow\",\"issuedAt\":\"2026-11-27T10:16:00Z\"}";
  tracker.receiveCommand(parseTrackerCommand(message, std::strlen(message)));
  std::printf("angle %d pending %d\n", tracker.angle(), tracker.publishPending() ? 1 : 0);
  printState(tracker.state());
  tracker.markPublished();
  tracker.tick(60000.0, 40000.0);
  std::printf("angle %d pending %d\n", tracker.angle(), tracker.publishPending() ? 1 : 0);
}

}  // namespace

int main(int argc, char **argv) {
  const char *command = argc > 1 ? argv[1] : "";
  if (std::strcmp(command, "grid") == 0) grid();
  else if (std::strcmp(command, "parse") == 0) parse();
  else if (std::strcmp(command, "state") == 0) states();
  else if (std::strcmp(command, "stow") == 0) stow();
  else {
    std::fprintf(stderr, "usage : dump_tracker grid|parse|state|stow\n");
    return 1;
  }
  return 0;
}
