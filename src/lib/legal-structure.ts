/** Shape of the legal pages: every string is a dictionary key (see i18n-app-legal.ts). */
export type LegalBlock = { p: string } | { ul: string[] } | { proofs: true };
export type LegalPageDef = { title: string; intro: string; sections: { title: string; blocks: LegalBlock[] }[] };

export const LEGAL_PAGES: Record<"terms" | "privacy" | "refunds", LegalPageDef> = {
  "terms": {
    "title": "legal.terms.title",
    "intro": "legal.terms.intro",
    "sections": [
      {
        "title": "legal.terms.s1.t",
        "blocks": [
          {
            "p": "legal.terms.s1.p1"
          },
          {
            "p": "legal.terms.s1.p2"
          }
        ]
      },
      {
        "title": "legal.terms.s2.t",
        "blocks": [
          {
            "p": "legal.terms.s2.p1"
          },
          {
            "p": "legal.terms.s2.p2"
          },
          {
            "p": "legal.terms.s2.p3"
          }
        ]
      },
      {
        "title": "legal.terms.s3.t",
        "blocks": [
          {
            "p": "legal.terms.s3.p1"
          },
          {
            "p": "legal.terms.s3.p2"
          },
          {
            "p": "legal.terms.s3.p3"
          }
        ]
      },
      {
        "title": "legal.terms.s4.t",
        "blocks": [
          {
            "p": "legal.terms.s4.p1"
          },
          {
            "ul": [
              "legal.terms.s4.li1",
              "legal.terms.s4.li2",
              "legal.terms.s4.li3",
              "legal.terms.s4.li4",
              "legal.terms.s4.li5"
            ]
          },
          {
            "p": "legal.terms.s4.p2"
          }
        ]
      },
      {
        "title": "legal.terms.s5.t",
        "blocks": [
          {
            "p": "legal.terms.s5.p1"
          }
        ]
      },
      {
        "title": "legal.terms.s6.t",
        "blocks": [
          {
            "p": "legal.terms.s6.p1"
          }
        ]
      },
      {
        "title": "legal.terms.s7.t",
        "blocks": [
          {
            "p": "legal.terms.s7.p1"
          }
        ]
      },
      {
        "title": "legal.terms.s8.t",
        "blocks": [
          {
            "p": "legal.terms.s8.p1"
          }
        ]
      },
      {
        "title": "legal.terms.s9.t",
        "blocks": [
          {
            "p": "legal.terms.s9.p1"
          },
          {
            "p": "legal.terms.s9.p2"
          }
        ]
      }
    ]
  },
  "privacy": {
    "title": "legal.privacy.title",
    "intro": "legal.privacy.intro",
    "sections": [
      {
        "title": "legal.privacy.s1.t",
        "blocks": [
          {
            "ul": [
              "legal.privacy.s1.li1",
              "legal.privacy.s1.li2",
              "legal.privacy.s1.li3",
              "legal.privacy.s1.li4",
              "legal.privacy.s1.li5"
            ]
          },
          {
            "p": "legal.privacy.s1.p1"
          }
        ]
      },
      {
        "title": "legal.privacy.s2.t",
        "blocks": [
          {
            "ul": [
              "legal.privacy.s2.li1",
              "legal.privacy.s2.li2",
              "legal.privacy.s2.li3",
              "legal.privacy.s2.li4"
            ]
          }
        ]
      },
      {
        "title": "legal.privacy.s3.t",
        "blocks": [
          {
            "p": "legal.privacy.s3.p1"
          },
          {
            "ul": [
              "legal.privacy.s3.li1",
              "legal.privacy.s3.li2",
              "legal.privacy.s3.li3",
              "legal.privacy.s3.li4"
            ]
          },
          {
            "p": "legal.privacy.s3.p2"
          }
        ]
      },
      {
        "title": "legal.privacy.s4.t",
        "blocks": [
          {
            "p": "legal.privacy.s4.p1"
          }
        ]
      },
      {
        "title": "legal.privacy.s5.t",
        "blocks": [
          {
            "p": "legal.privacy.s5.p1"
          },
          {
            "p": "legal.privacy.s5.p2"
          }
        ]
      },
      {
        "title": "legal.privacy.s6.t",
        "blocks": [
          {
            "p": "legal.privacy.s6.p1"
          }
        ]
      }
    ]
  },
  "refunds": {
    "title": "legal.refunds.title",
    "intro": "legal.refunds.intro",
    "sections": [
      {
        "title": "legal.refunds.s1.t",
        "blocks": [
          {
            "p": "legal.refunds.s1.p1"
          },
          {
            "p": "legal.refunds.s1.p2"
          },
          {
            "p": "legal.refunds.s1.p3"
          }
        ]
      },
      {
        "title": "legal.refunds.s2.t",
        "blocks": [
          {
            "p": "legal.refunds.s2.p1"
          },
          {
            "p": "legal.refunds.s2.p2"
          },
          {
            "ul": [
              "legal.refunds.s2.li1",
              "legal.refunds.s2.li2",
              "legal.refunds.s2.li3"
            ]
          },
          {
            "p": "legal.refunds.s2.p3"
          }
        ]
      },
      {
        "title": "legal.refunds.s3.t",
        "blocks": [
          {
            "p": "legal.refunds.s3.p1"
          }
        ]
      },
      {
        "title": "legal.refunds.s4.t",
        "blocks": [
          {
            "p": "legal.refunds.s4.p1"
          },
          {
            "proofs": true
          },
          {
            "p": "legal.refunds.s4.p2"
          }
        ]
      },
      {
        "title": "legal.refunds.s5.t",
        "blocks": [
          {
            "ul": [
              "legal.refunds.s5.li1",
              "legal.refunds.s5.li2",
              "legal.refunds.s5.li3",
              "legal.refunds.s5.li4"
            ]
          }
        ]
      },
      {
        "title": "legal.refunds.s6.t",
        "blocks": [
          {
            "p": "legal.refunds.s6.p1"
          }
        ]
      }
    ]
  }
};

export const LEGAL_PROOF_KEYS = ["legal.proof1", "legal.proof2", "legal.proof3", "legal.proof4", "legal.proof5"] as const;
