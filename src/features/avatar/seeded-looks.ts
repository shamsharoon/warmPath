import type { Look } from "@/features/plaza/look";

// Plaza prototype (flag only): looks generated from real headshots by
// src/features/avatar/photo.ts, keyed by live person id (the profile URL's
// GitHub handle). Ali Shamsi is github.com/shambo2.
export const SEEDED_LOOKS: Record<string, Look> = {
  shambo2: {
    "face": {
      "shape": "oval",
      "skin": "#efbd98",
      "width": 0.5,
      "freckles": false,
      "blush": false
    },
    "hair": {
      "style": "swoop",
      "color": "#3b2a20",
      "flip": false
    },
    "eyes": {
      "style": "almond",
      "color": "#2a1d17",
      "size": 0.5,
      "spacing": 0.5,
      "height": 0.5
    },
    "brows": {
      "style": "soft",
      "height": 0.5
    },
    "nose": {
      "style": "small",
      "size": 0.5
    },
    "mouth": {
      "style": "grin",
      "size": 0.5
    },
    "facialHair": {
      "beard": "goatee",
      "mustache": "thin"
    },
    "glasses": {
      "style": "square",
      "color": "#2a2a2e"
    },
    "body": {
      "height": 0.5,
      "build": 0.5,
      "shirt": "#1f2937",
      "pants": "#2d3142"
    }
  },
};
