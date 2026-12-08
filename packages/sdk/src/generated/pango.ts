/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/pango.json`.
 */
export type Pango = {
  "address": "7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo",
  "metadata": {
    "name": "pango",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "claimFade",
      "discriminator": [
        205,
        125,
        2,
        42,
        229,
        81,
        70,
        209
      ],
      "accounts": [
        {
          "name": "fader",
          "relations": [
            "fade"
          ]
        },
        {
          "name": "mint",
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "faderToken",
          "writable": true
        },
        {
          "name": "position",
          "writable": true,
          "relations": [
            "fade"
          ]
        },
        {
          "name": "fade",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  97,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "position"
              },
              {
                "kind": "account",
                "path": "fader"
              },
              {
                "kind": "account",
                "path": "fade.nonce",
                "account": "fade"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "closePosition",
      "discriminator": [
        123,
        134,
        81,
        0,
        49,
        68,
        98,
        98
      ],
      "accounts": [
        {
          "name": "trader",
          "signer": true
        },
        {
          "name": "settlement",
          "accounts": [
            {
              "name": "owner",
              "relations": [
                "position"
              ]
            },
            {
              "name": "mint",
              "relations": [
                "vault"
              ]
            },
            {
              "name": "vault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "mint"
                  }
                ]
              },
              "relations": [
                "position"
              ]
            },
            {
              "name": "vaultToken",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      118,
                      97,
                      117,
                      108,
                      116,
                      95,
                      116,
                      111,
                      107,
                      101,
                      110
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "vault"
                  }
                ]
              }
            },
            {
              "name": "ownerToken",
              "writable": true
            },
            {
              "name": "position",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      112,
                      111,
                      115,
                      105,
                      116,
                      105,
                      111,
                      110
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "owner"
                  },
                  {
                    "kind": "account",
                    "path": "position.nonce",
                    "account": "position"
                  }
                ]
              }
            },
            {
              "name": "priceUpdate"
            },
            {
              "name": "tokenProgram",
              "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
            }
          ]
        }
      ],
      "args": [
        {
          "name": "minPayout",
          "type": "u64"
        }
      ]
    },
    {
      "name": "configurePerps",
      "discriminator": [
        100,
        167,
        62,
        190,
        233,
        36,
        229,
        181
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.mint",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        },
        {
          "name": "volBps",
          "type": {
            "array": [
              "u32",
              3
            ]
          }
        }
      ]
    },
    {
      "name": "fundVault",
      "discriminator": [
        26,
        33,
        207,
        242,
        119,
        108,
        134,
        73
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "mint",
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "adminToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initSimOracle",
      "discriminator": [
        3,
        242,
        2,
        186,
        13,
        189,
        52,
        198
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "program",
          "address": "7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo"
        },
        {
          "name": "programData"
        },
        {
          "name": "simOracle",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  105,
                  109,
                  95,
                  111,
                  114,
                  97,
                  99,
                  108,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "authority",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "initializeVault",
      "discriminator": [
        48,
        191,
        163,
        44,
        71,
        129,
        63,
        164
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "program",
          "address": "7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo"
        },
        {
          "name": "programData"
        },
        {
          "name": "mint"
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "openFade",
      "discriminator": [
        220,
        11,
        162,
        167,
        78,
        224,
        73,
        62
      ],
      "accounts": [
        {
          "name": "fader",
          "writable": true,
          "signer": true
        },
        {
          "name": "mint",
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "faderToken",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "fade",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  97,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "position"
              },
              {
                "kind": "account",
                "path": "fader"
              },
              {
                "kind": "arg",
                "path": "nonce"
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "nonce",
          "type": "u64"
        },
        {
          "name": "shareBps",
          "type": "u16"
        },
        {
          "name": "maxStake",
          "type": "u64"
        }
      ]
    },
    {
      "name": "openPosition",
      "discriminator": [
        135,
        128,
        47,
        77,
        15,
        152,
        240,
        49
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "mint",
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "ownerToken",
          "writable": true
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "args.nonce"
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "openPositionArgs"
            }
          }
        }
      ]
    },
    {
      "name": "ping",
      "discriminator": [
        173,
        0,
        94,
        236,
        73,
        133,
        225,
        153
      ],
      "accounts": [],
      "args": []
    },
    {
      "name": "readExpiryPrice",
      "discriminator": [
        12,
        132,
        207,
        9,
        99,
        156,
        213,
        243
      ],
      "accounts": [
        {
          "name": "priceUpdate"
        }
      ],
      "args": [
        {
          "name": "market",
          "type": {
            "defined": {
              "name": "oracleMarket"
            }
          }
        },
        {
          "name": "expiry",
          "type": "i64"
        }
      ],
      "returns": "u64"
    },
    {
      "name": "readPrice",
      "discriminator": [
        118,
        121,
        51,
        85,
        223,
        117,
        209,
        124
      ],
      "accounts": [
        {
          "name": "priceUpdate"
        }
      ],
      "args": [
        {
          "name": "market",
          "type": {
            "defined": {
              "name": "oracleMarket"
            }
          }
        }
      ],
      "returns": "u64"
    },
    {
      "name": "setSimPrices",
      "discriminator": [
        142,
        66,
        83,
        67,
        186,
        247,
        238,
        189
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true
        },
        {
          "name": "simOracle",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  105,
                  109,
                  95,
                  111,
                  114,
                  97,
                  99,
                  108,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "start",
          "type": "i64"
        },
        {
          "name": "prices",
          "type": {
            "vec": "u64"
          }
        }
      ]
    },
    {
      "name": "settlePosition",
      "discriminator": [
        33,
        156,
        74,
        218,
        215,
        42,
        112,
        175
      ],
      "accounts": [
        {
          "name": "owner",
          "relations": [
            "position"
          ]
        },
        {
          "name": "mint",
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "ownerToken",
          "writable": true
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "position.nonce",
                "account": "position"
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "withdrawVault",
      "discriminator": [
        135,
        7,
        237,
        120,
        149,
        94,
        95,
        7
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "mint",
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "vaultToken",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  116,
                  111,
                  107,
                  101,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "adminToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "fade",
      "discriminator": [
        11,
        84,
        108,
        21,
        155,
        58,
        162,
        247
      ]
    },
    {
      "name": "position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    },
    {
      "name": "priceUpdateV2",
      "discriminator": [
        34,
        241,
        35,
        99,
        157,
        126,
        244,
        205
      ]
    },
    {
      "name": "simOracle",
      "discriminator": [
        237,
        49,
        101,
        64,
        21,
        59,
        47,
        89
      ]
    },
    {
      "name": "vault",
      "discriminator": [
        211,
        8,
        232,
        43,
        2,
        152,
        117,
        119
      ]
    }
  ],
  "events": [
    {
      "name": "fadeClaimed",
      "discriminator": [
        140,
        138,
        75,
        159,
        47,
        64,
        38,
        166
      ]
    },
    {
      "name": "fadeOpened",
      "discriminator": [
        24,
        154,
        2,
        0,
        236,
        44,
        180,
        124
      ]
    },
    {
      "name": "positionClosed",
      "discriminator": [
        157,
        163,
        227,
        228,
        13,
        97,
        138,
        121
      ]
    },
    {
      "name": "positionOpened",
      "discriminator": [
        237,
        175,
        243,
        230,
        147,
        117,
        101,
        121
      ]
    },
    {
      "name": "positionSettled",
      "discriminator": [
        75,
        100,
        92,
        189,
        245,
        116,
        252,
        221
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "wrongFeed",
      "msg": "Price update does not match the requested market"
    },
    {
      "code": 6001,
      "name": "unverifiedPrice",
      "msg": "Price update is not fully verified"
    },
    {
      "code": 6002,
      "name": "stalePrice",
      "msg": "Price update is too old"
    },
    {
      "code": 6003,
      "name": "futurePrice",
      "msg": "Price update is too far in the future"
    },
    {
      "code": 6004,
      "name": "nonPositivePrice",
      "msg": "USD price must be positive"
    },
    {
      "code": 6005,
      "name": "wideConfidence",
      "msg": "Price confidence interval is too wide"
    },
    {
      "code": 6006,
      "name": "invalidScale",
      "msg": "Price cannot be represented in 6-decimal USD units"
    },
    {
      "code": 6007,
      "name": "invalidExpiry",
      "msg": "Expiry timestamp must be positive"
    },
    {
      "code": 6008,
      "name": "notExpired",
      "msg": "Position has not reached its expiry"
    },
    {
      "code": 6009,
      "name": "expiryNotCovered",
      "msg": "Price update does not cover the position's expiry"
    },
    {
      "code": 6100,
      "name": "invalidUpgradeAuthority",
      "msg": "Vault initialization requires the program upgrade authority"
    },
    {
      "code": 6101,
      "name": "invalidMint",
      "msg": "Vault requires an allowed six-decimal dollar mint"
    },
    {
      "code": 6102,
      "name": "invalidAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6103,
      "name": "insufficientAvailableBalance",
      "msg": "Withdrawal would spend reserved collateral"
    },
    {
      "code": 6200,
      "name": "tradingPaused",
      "msg": "Opening positions is paused"
    },
    {
      "code": 6201,
      "name": "staleVolatility",
      "msg": "Volatility has not been set or has expired"
    },
    {
      "code": 6202,
      "name": "invalidVolatility",
      "msg": "Volatility is outside the supported range"
    },
    {
      "code": 6203,
      "name": "invalidPositionTerms",
      "msg": "Position terms are outside the supported range"
    },
    {
      "code": 6204,
      "name": "slippageExceeded",
      "msg": "Price or quantity exceeded the trader's limit"
    },
    {
      "code": 6205,
      "name": "utilizationExceeded",
      "msg": "Position would exceed vault utilization limits"
    },
    {
      "code": 6206,
      "name": "alreadySettled",
      "msg": "Position has already settled"
    },
    {
      "code": 6207,
      "name": "positionAccounting",
      "msg": "Position accounting overflow or reserve mismatch"
    },
    {
      "code": 6208,
      "name": "notPositionOwner",
      "msg": "Only the position owner can close early"
    },
    {
      "code": 6209,
      "name": "closeCutoff",
      "msg": "Position is within the early-close cutoff or has expired"
    },
    {
      "code": 6300,
      "name": "invalidFadeShare",
      "msg": "Fade share is zero or exceeds the shares left on this position"
    },
    {
      "code": 6301,
      "name": "selfFade",
      "msg": "A trader cannot fade their own position"
    },
    {
      "code": 6302,
      "name": "invalidFadeStake",
      "msg": "Fade stake is zero or exceeds the fader's limit"
    },
    {
      "code": 6303,
      "name": "fadePositionActive",
      "msg": "The underlying position has not finalized"
    },
    {
      "code": 6304,
      "name": "fadeAlreadyClaimed",
      "msg": "Fade has already been claimed"
    },
    {
      "code": 6400,
      "name": "notSimAuthority",
      "msg": "Only the sim oracle authority can publish sim prices"
    },
    {
      "code": 6401,
      "name": "invalidSimPrices",
      "msg": "Sim prices must be new, past, positive and at most 64 per call"
    }
  ],
  "types": [
    {
      "name": "fade",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "fader",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "shareBps",
            "type": "u16"
          },
          {
            "name": "stake",
            "type": "u64"
          },
          {
            "name": "premium",
            "type": "u64"
          },
          {
            "name": "claimed",
            "type": "bool"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "fadeClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "fade",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "fader",
            "type": "pubkey"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "fadeOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "fade",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "fader",
            "type": "pubkey"
          },
          {
            "name": "shareBps",
            "type": "u16"
          },
          {
            "name": "premium",
            "type": "u64"
          },
          {
            "name": "stake",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "openPositionArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "market",
            "type": {
              "defined": {
                "name": "oracleMarket"
              }
            }
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "spreadSide"
              }
            }
          },
          {
            "name": "leverage",
            "type": "u8"
          },
          {
            "name": "durationIndex",
            "type": "u8"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "limitPrice",
            "type": "u64"
          },
          {
            "name": "minQuantityNanos",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "oracleMarket",
      "docs": [
        "Markets allowed by Pango. Append variants to keep existing instruction discriminants stable."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "solUsd"
          },
          {
            "name": "btcUsd"
          },
          {
            "name": "ethUsd"
          },
          {
            "name": "solSim"
          }
        ]
      }
    },
    {
      "name": "position",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "market",
            "type": {
              "defined": {
                "name": "oracleMarket"
              }
            }
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "spreadSide"
              }
            }
          },
          {
            "name": "leverage",
            "type": "u8"
          },
          {
            "name": "durationIndex",
            "type": "u8"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "fee",
            "type": "u64"
          },
          {
            "name": "entryPrice",
            "type": "u64"
          },
          {
            "name": "floor",
            "type": "u64"
          },
          {
            "name": "cap",
            "type": "u64"
          },
          {
            "name": "quantityNanos",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "expiry",
            "type": "i64"
          },
          {
            "name": "settled",
            "type": "bool"
          },
          {
            "name": "settlementPrice",
            "type": "u64"
          },
          {
            "name": "payout",
            "type": "u64"
          },
          {
            "name": "closedEarly",
            "type": "bool"
          },
          {
            "name": "filledBps",
            "type": "u16"
          },
          {
            "name": "claimedBps",
            "type": "u16"
          },
          {
            "name": "fadeClaimsLocked",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "market",
            "type": {
              "defined": {
                "name": "oracleMarket"
              }
            }
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "spreadSide"
              }
            }
          },
          {
            "name": "entryPrice",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "expiry",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "positionSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "settlementPrice",
            "type": "u64"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceFeedMessage",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "docs": [
              "`FeedId` but avoid the type alias because of compatibility issues with Anchor's `idl-build` feature."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "docs": [
              "The timestamp of this price update in seconds"
            ],
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "docs": [
              "The timestamp of the previous price update. This field is intended to allow users to",
              "identify the single unique price update for any moment in time:",
              "for any time t, the unique update is the one such that prev_publish_time < t <= publish_time.",
              "",
              "Note that there may not be such an update while we are migrating to the new message-sending logic,",
              "as some price updates on pythnet may not be sent to other chains (because the message-sending",
              "logic may not have triggered). We can solve this problem by making the message-sending mandatory",
              "(which we can do once publishers have migrated over).",
              "",
              "Additionally, this field may be equal to publish_time if the message is sent on a slot where",
              "where the aggregation was unsuccesful. This problem will go away once all publishers have",
              "migrated over to a recent version of pyth-agent."
            ],
            "type": "i64"
          },
          {
            "name": "emaPrice",
            "type": "i64"
          },
          {
            "name": "emaConf",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceUpdateV2",
      "docs": [
        "A price update account. This account is used by the Pyth Receiver program to store a verified price update from a Pyth price feed.",
        "It contains:",
        "- `write_authority`: The write authority for this account. This authority can close this account to reclaim rent or update the account to contain a different price update.",
        "- `verification_level`: The [`VerificationLevel`] of this price update. This represents how many Wormhole guardian signatures have been verified for this price update.",
        "- `price_message`: The actual price update.",
        "- `posted_slot`: The slot at which this price update was posted."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writeAuthority",
            "type": "pubkey"
          },
          {
            "name": "verificationLevel",
            "type": {
              "defined": {
                "name": "verificationLevel"
              }
            }
          },
          {
            "name": "priceMessage",
            "type": {
              "defined": {
                "name": "priceFeedMessage"
              }
            }
          },
          {
            "name": "postedSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "simEntry",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "time",
            "type": "i64"
          },
          {
            "name": "price",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "simOracle",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "latestTime",
            "type": "i64"
          },
          {
            "name": "latestPrice",
            "type": "u64"
          },
          {
            "name": "entries",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "simEntry"
                  }
                },
                512
              ]
            }
          }
        ]
      }
    },
    {
      "name": "spreadSide",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "long"
          },
          {
            "name": "short"
          }
        ]
      }
    },
    {
      "name": "vault",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "totalLocked",
            "type": "u64"
          },
          {
            "name": "sideLocked",
            "type": {
              "array": [
                "u64",
                2
              ]
            }
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "volBps",
            "type": {
              "array": [
                "u32",
                3
              ]
            }
          },
          {
            "name": "volUpdatedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "verificationLevel",
      "docs": [
        "Pyth price updates are bridged to all blockchains via Wormhole.",
        "Using the price updates on another chain requires verifying the signatures of the Wormhole guardians.",
        "The usual process is to check the signatures for two thirds of the total number of guardians, but this can be cumbersome on Solana because of the transaction size limits,",
        "so we also allow for partial verification.",
        "",
        "This enum represents how much a price update has been verified:",
        "- If `Full`, we have verified the signatures for two thirds of the current guardians.",
        "- If `Partial`, only `num_signatures` guardian signatures have been checked.",
        "",
        "# Warning",
        "Using partially verified price updates is dangerous, as it lowers the threshold of guardians that need to collude to produce a malicious price update."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "partial",
            "fields": [
              {
                "name": "numSignatures",
                "type": "u8"
              }
            ]
          },
          {
            "name": "full"
          }
        ]
      }
    }
  ]
};
