// Written by tools/build-ships.ts from the drawings in docs/ships. Do not edit: run
// `npm run build:ships`.

export interface ShipShape { d: string; fill: string | null; stroke: string | null; width: number }

export interface ShipArt {
  /** From the pivot to the farthest of the hull and any sails, the wake left out. */
  reach: number;
  /** The reach with the wake counted: nothing else is drawn this near the pivot. */
  span: number;
  /** From the pivot to the point of the bow. */
  bow: number;
  wake: readonly ShipShape[];
  hull: readonly ShipShape[];
  /** Drawn to starboard, the bow up. */
  sails: Readonly<Record<'full' | 'slack' | 'furled', readonly ShipShape[]>>;
}

export const SHIP_ART: Readonly<Record<string, ShipArt>> = {
  "sanbuq": {
    "reach": 45,
    "span": 52,
    "bow": 44,
    "wake": [
      {
        "d": "M-5.9 28.3 C-4.2 39.2 -1.7 46.8 0 51.9 C1.7 46.8 4.2 39.2 5.9 28.3Z",
        "fill": "#688CC8",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-2.5 -43.2 C-6.3 -38.1 -9.7 -32.2 -11.8 -25.5",
        "fill": null,
        "stroke": "#BCC9E6",
        "width": 1.5
      },
      {
        "d": "M2.5 -43.2 C6.3 -38.1 9.7 -32.2 11.8 -25.5",
        "fill": null,
        "stroke": "#BCC9E6",
        "width": 1.5
      }
    ],
    "hull": [
      {
        "d": "M0 -44 C3.8 -33.9 10.9 -21.3 11.4 -5.3 C11.8 8.1 10.1 20.8 8.4 30 L-8.4 30 C-10.1 20.8 -11.8 8.1 -11.4 -5.3 C-10.9 -21.3 -3.8 -33.9 0 -44Z",
        "fill": "#7A5230",
        "stroke": "#1E1A17",
        "width": 2
      },
      {
        "d": "M0 -33.9 C2.1 -27.2 5.9 -18.8 6.3 -5.3 C6.7 7.3 5.9 17.4 4.6 25 L-4.6 25 C-5.9 17.4 -6.7 7.3 -6.3 -5.3 C-5.9 -18.8 -2.1 -27.2 0 -33.9Z",
        "fill": "#C79A62",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-6.3 15.7 L6.3 15.7 L4.6 25 L-4.6 25Z",
        "fill": "#C8321E",
        "stroke": "#1E1A17",
        "width": 1
      },
      {
        "d": "M-1.9 -17.9 a1.9 1.9 0 1 0 3.8 0 a1.9 1.9 0 1 0 -3.8 0Z",
        "fill": "#1E1A17",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-1.5 16.5 a1.5 1.5 0 1 0 3 0 a1.5 1.5 0 1 0 -3 0Z",
        "fill": "#1E1A17",
        "stroke": null,
        "width": 0
      }
    ],
    "sails": {
      "full": [
        {
          "d": "M-5.9 -41.5 C16.8 -36.4 24.4 -9.5 8.4 9 C14.3 -7 9.2 -28.9 -5.9 -41.5Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        },
        {
          "d": "M-3.4 6.5 C10.1 9 14.3 22.4 5 30.8 C8.4 22.4 5.9 12.3 -3.4 6.5Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        }
      ],
      "slack": [
        {
          "d": "M-3.4 -41.5 C7.6 -35.6 10.9 -11.2 5 9 C6.7 -7.8 3.4 -28.9 -3.4 -41.5Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        },
        {
          "d": "M-2.1 6.5 C5.9 9 8.8 21.6 3.4 30.8 C4.2 21.6 2.5 13.2 -2.1 6.5Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        }
      ],
      "furled": [
        {
          "d": "M-1.7 -39.8 C1.7 -25.5 4.6 -8.7 2.5 7.3 C-0.4 -7.8 -3.4 -25.5 -1.7 -39.8Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.2
        },
        {
          "d": "M-1.3 8.1 C1.7 14.9 3.8 23.3 1.7 30.8 C-1.3 24.1 -2.9 14.9 -1.3 8.1Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.2
        }
      ]
    }
  },
  "mtepe": {
    "reach": 36,
    "span": 40,
    "bow": 35,
    "wake": [
      {
        "d": "M-4 19 C-3 28 -1 35 0 40 C1 35 3 28 4 19Z",
        "fill": "#688CC8",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-2 -34 C-5 -30 -7.5 -25 -9 -20",
        "fill": null,
        "stroke": "#BCC9E6",
        "width": 1.5
      },
      {
        "d": "M2 -34 C5 -30 7.5 -25 9 -20",
        "fill": null,
        "stroke": "#BCC9E6",
        "width": 1.5
      }
    ],
    "hull": [
      {
        "d": "M0 -35 C3 -27 8.5 -16 8.5 -3 C8.5 9 5.5 18 0 23 C-5.5 18 -8.5 9 -8.5 -3 C-8.5 -16 -3 -27 0 -35Z",
        "fill": "#7A5230",
        "stroke": "#1E1A17",
        "width": 2
      },
      {
        "d": "M0 -26 C2 -21 4.6 -13 4.6 -3 C4.6 6 3 13 0 17 C-3 13 -4.6 6 -4.6 -3 C-4.6 -13 -2 -21 0 -26Z",
        "fill": "#C79A62",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-3.4 -17 L3.4 -17 M-4.5 -9 L4.5 -9 M-4.5 3 L4.5 3",
        "fill": null,
        "stroke": "#7A5230",
        "width": 1.3
      },
      {
        "d": "M-4 8.5 L4 8.5 C3.4 12 2 15 0 17 C-2 15 -3.4 12 -4 8.5Z",
        "fill": "#C8321E",
        "stroke": "#1E1A17",
        "width": 1
      },
      {
        "d": "M-1.7 -5 a1.7 1.7 0 1 0 3.4 0 a1.7 1.7 0 1 0 -3.4 0Z",
        "fill": "#1E1A17",
        "stroke": null,
        "width": 0
      }
    ],
    "sails": {
      "full": [
        {
          "d": "M-13 -10 C-7 -22 10 -20 14 -2 C7 -10 -4 -12 -13 -10Z",
          "fill": "#DDBE7A",
          "stroke": "#1E1A17",
          "width": 1.5
        }
      ],
      "slack": [
        {
          "d": "M-12 -11 C-6 -17 8 -15 13 -3 C7 -9 -4 -11 -12 -11Z",
          "fill": "#DDBE7A",
          "stroke": "#1E1A17",
          "width": 1.5
        }
      ],
      "furled": [
        {
          "d": "M-1.5 -22 C2.2 -13 4.2 -2 2 8 C-1.4 -1 -3.4 -13 -1.5 -22Z",
          "fill": "#DDBE7A",
          "stroke": "#1E1A17",
          "width": 1.2
        }
      ]
    }
  },
  "gujarati-merchantman": {
    "reach": 52,
    "span": 55,
    "bow": 51,
    "wake": [
      {
        "d": "M-9 32 C-6.5 43 -2.5 50 0 55 C2.5 50 6.5 43 9 32Z",
        "fill": "#688CC8",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-3 -50 C-8 -44 -13 -36 -16 -27",
        "fill": null,
        "stroke": "#BCC9E6",
        "width": 1.5
      },
      {
        "d": "M3 -50 C8 -44 13 -36 16 -27",
        "fill": null,
        "stroke": "#BCC9E6",
        "width": 1.5
      }
    ],
    "hull": [
      {
        "d": "M0 -51 C7 -42 15 -28 15.5 -6 C16 12 14.5 25 13 34 L-13 34 C-14.5 25 -16 12 -15.5 -6 C-15 -28 -7 -42 0 -51Z",
        "fill": "#7A5230",
        "stroke": "#1E1A17",
        "width": 2
      },
      {
        "d": "M0 -42 C5 -35 10.5 -25 11 -6 C11.4 10 10.4 21 9.4 29.5 L-9.4 29.5 C-10.4 21 -11.4 10 -11 -6 C-10.5 -25 -5 -35 0 -42Z",
        "fill": "#C79A62",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-11 12 L11 12 L10.2 21.5 L-10.2 21.5Z",
        "fill": "#E0BB84",
        "stroke": "#1E1A17",
        "width": 1
      },
      {
        "d": "M-10.2 21.5 L10.2 21.5 L9.4 29.5 L-9.4 29.5Z",
        "fill": "#C8321E",
        "stroke": "#1E1A17",
        "width": 1
      },
      {
        "d": "M-4 -20 L4 -20 L4 -13 L-4 -13Z",
        "fill": "#7A5230",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-4 1 L4 1 L4 8 L-4 8Z",
        "fill": "#7A5230",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-1.7 -31 a1.7 1.7 0 1 0 3.4 0 a1.7 1.7 0 1 0 -3.4 0Z",
        "fill": "#1E1A17",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-2.1 -6 a2.1 2.1 0 1 0 4.2 0 a2.1 2.1 0 1 0 -4.2 0Z",
        "fill": "#1E1A17",
        "stroke": null,
        "width": 0
      },
      {
        "d": "M-1.6 17 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0Z",
        "fill": "#1E1A17",
        "stroke": null,
        "width": 0
      }
    ],
    "sails": {
      "full": [
        {
          "d": "M-4 -49 C12 -46 18 -32 8 -21 C12 -31 8 -42 -4 -49Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        },
        {
          "d": "M-6 -26 C20 -22 28 2 10 19 C17 2 11 -16 -6 -26Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        },
        {
          "d": "M-4 12 C12 14 17 28 7 37 C10 28 7 18 -4 12Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        }
      ],
      "slack": [
        {
          "d": "M-2.5 -49 C6 -45 9 -32 5 -21 C3 -31 1.5 -41 -2.5 -49Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        },
        {
          "d": "M-4 -26 C9 -21 13 1 6 19 C7 3 4 -15 -4 -26Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        },
        {
          "d": "M-2.5 12 C7 15 10 27 4.5 37 C4.5 28 2.5 19 -2.5 12Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.5
        }
      ],
      "furled": [
        {
          "d": "M-1 -47 C2 -40 3.8 -30 2 -22 C-0.6 -29 -2.4 -40 -1 -47Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.2
        },
        {
          "d": "M-1.5 -24 C2.5 -12 5 4 2.5 17 C-1 5 -3.5 -12 -1.5 -24Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.2
        },
        {
          "d": "M-1 13 C2 19 3.8 29 2 36 C-0.6 30 -2.4 19 -1 13Z",
          "fill": "#FAF7EE",
          "stroke": "#1E1A17",
          "width": 1.2
        }
      ]
    }
  }
};
