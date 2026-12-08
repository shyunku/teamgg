import PersistStore from "../utils/PersistStore";

// Remembers, per role (owner | member | viewer), whether the custom game guide opened by itself
// and whether the coach bubble on my row was dismissed, so each shows once per role.
export const customGameGuideStore = PersistStore("custom_game_guide", {
  guideSeen: {},
  coachSeen: {},
});
