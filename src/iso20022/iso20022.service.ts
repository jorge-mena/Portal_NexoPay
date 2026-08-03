import { Injectable } from '@nestjs/common';

export interface Pacs008JsonPayload {
  Document: {
    FIToFICstmrCdtTrf: {
      GrpHdr: {
        MsgId: string;
        CreDtTm: string;
        NbOfTxs: string;
        SttlmInf: {
          SttlmMtd: string;
        };
      };
      CdtTrfTxInf: {
        PmtId: {
          EndToEndId: string;
          UETR: string;
        };
        IntrBkSttlmAmt: {
          Value: number;
          Ccy: string;
        };
        Dbtr: {
          Nm: string;
          AccountId: string;
          Iban: string;
          Bic: string;
        };
        Cdtr: {
          Nm: string;
          AccountId: string;
          Iban: string;
          Bic: string;
        };
      };
    };
  };
}

export interface Camt054JsonPayload {
  Document: {
    BkToCstmrNtfctn: {
      GrpHdr: {
        MsgId: string;
        CreDtTm: string;
      };
      Ntfctn: {
        Id: string;
        Acct: {
          Id: {
            Othr: {
              Id: string; // Account ID / IBAN
            };
          };
        };
        Ntry: {
          Amt: {
            Value: number;
            Ccy: string;
          };
          CdtDbtInd: 'CRDT' | 'DBIT'; // Credit or Debit indicator
          Sts: 'BOOK' | 'RJCT';       // Booked or Rejected
          BookgDt: {
            Dt: string;
          };
          NtryDtls: {
            TxDtls: {
              Refs: {
                EndToEndId: string;
                UETR: string;
              };
              AddtlTxInf?: string;
            };
          };
        };
      };
    };
  };
}

@Injectable()
export class Iso20022Service {
  buildPacs008Json(params: {
    msgId: string;
    endToEndId: string;
    uetr: string;
    amount: number;
    currency: string;
    debtor: { id: string; name?: string; iban: string; bic: string };
    creditor: { id: string; name?: string; iban: string; bic: string };
  }): Pacs008JsonPayload {
    return {
      Document: {
        FIToFICstmrCdtTrf: {
          GrpHdr: {
            MsgId: params.msgId,
            CreDtTm: new Date().toISOString(),
            NbOfTxs: '1',
            SttlmInf: {
              SttlmMtd: 'CLRG',
            },
          },
          CdtTrfTxInf: {
            PmtId: {
              EndToEndId: params.endToEndId,
              UETR: params.uetr,
            },
            IntrBkSttlmAmt: {
              Value: params.amount,
              Ccy: params.currency,
            },
            Dbtr: {
              Nm: params.debtor.name || `ACCOUNT-${params.debtor.id}`,
              AccountId: params.debtor.id,
              Iban: params.debtor.iban,
              Bic: params.debtor.bic,
            },
            Cdtr: {
              Nm: params.creditor.name || `ACCOUNT-${params.creditor.id}`,
              AccountId: params.creditor.id,
              Iban: params.creditor.iban,
              Bic: params.creditor.bic,
            },
          },
        },
      },
    };
  }

  /**
   * Mapea el resultado del procesamiento (Liquidado / Rechazado) a una notificación ISO 20022 camt.054
   * (Bank-to-Customer Debit/Credit Notification).
   */
  buildCamt054Json(params: {
    msgId: string;
    accountId: string;
    amount: number;
    currency: string;
    indicator: 'CRDT' | 'DBIT';
    status: 'BOOK' | 'RJCT';
    endToEndId: string;
    uetr: string;
    reason?: string;
  }): Camt054JsonPayload {
    return {
      Document: {
        BkToCstmrNtfctn: {
          GrpHdr: {
            MsgId: params.msgId,
            CreDtTm: new Date().toISOString(),
          },
          Ntfctn: {
            Id: `NTF-${Date.now()}`,
            Acct: {
              Id: {
                Othr: {
                  Id: params.accountId,
                },
              },
            },
            Ntry: {
              Amt: {
                Value: params.amount,
                Ccy: params.currency,
              },
              CdtDbtInd: params.indicator,
              Sts: params.status,
              BookgDt: {
                Dt: new Date().toISOString(),
              },
              NtryDtls: {
                TxDtls: {
                  Refs: {
                    EndToEndId: params.endToEndId,
                    UETR: params.uetr,
                  },
                  AddtlTxInf: params.reason || (params.status === 'BOOK' ? 'SETTLED_SUCCESSFULLY' : 'TRANSACTION_REJECTED'),
                },
              },
            },
          },
        },
      },
    };
  }
}
