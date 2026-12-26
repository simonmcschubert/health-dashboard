// Small source fixtures shared by the pipeline tests.
import { HUMAN_DISEASE_ROOT } from './mondo.ts';

export const OBO = `format-version: 1.2
data-version: releases/2026-11-03

[Term]
id: ${HUMAN_DISEASE_ROOT}
name: human disease

[Term]
id: MONDO:0000100
name: viral hepatitis
is_a: ${HUMAN_DISEASE_ROOT} ! human disease

[Term]
id: MONDO:0005231
name: hepatitis C virus infection
def: "A viral infection caused by the \\"hepatitis C\\" virus." [NCIT:C3098]
synonym: "hepatitis C infection" EXACT [DOID:1883]
synonym: "NANBH" EXACT ABBREVIATION [DOID:1883]
synonym: "chronic hepatitis C" NARROW []
xref: MESH:D006526 {source="DOID:1883", source="MONDO:equivalentTo"}
xref: MESH:D999999 {source="DOID:1883"}
is_a: MONDO:0000100 {source="EFO:0003047"} ! viral hepatitis

[Term]
id: MONDO:0005354
name: chronic hepatitis C virus infection
subset: rare
xref: MESH:D019698 {source="MONDO:equivalentTo"}
is_a: MONDO:0005231 ! hepatitis C virus infection

[Term]
id: MONDO:0000200
name: retired disease
is_obsolete: true
is_a: MONDO:0000100

[Term]
id: MONDO:0005583
name: non-human animal disease

[Typedef]
id: RO:0002200
name: has phenotype
`;

export const MESH = `*NEWRECORD
RECTYPE = D
MH = Hepatitis C, Chronic
ENTRY = Chronic Hepatitis C|T047|EQV
UI = D019698

*NEWRECORD
RECTYPE = D
MH = Purpura, Thrombocytopenic, Idiopathic
ENTRY = Idiopathic Thrombocytopenic Purpura
ENTRY = Immune Thrombocytopenia
UI = D016553
`;

export const EMA = {
  meta: { timestamp: '2026-11-07T18:01:38Z', total_records: 4 },
  data: [
    {
      category: 'Human',
      medicine_status: 'Authorised',
      name_of_medicine: 'Epclusa',
      ema_product_number: 'EMEA/H/C/000001',
      active_substance: 'sofosbuvir;velpatasvir',
      therapeutic_area_mesh: 'Hepatitis C, Chronic',
      marketing_authorisation_date: '06/07/2016',
      generic: 'No',
      biosimilar: 'No',
      orphan_medicine: 'No',
      advanced_therapy: 'No',
      conditional_approval: 'No',
      medicine_url: 'https://www.ema.europa.eu/en/medicines/human/EPAR/epclusa',
    },
    { category: 'Veterinary', medicine_status: 'Authorised', name_of_medicine: 'Vet', marketing_authorisation_date: '01/01/2020', medicine_url: 'https://x' },
    { category: 'Human', medicine_status: 'Withdrawn', name_of_medicine: 'Old', marketing_authorisation_date: '01/01/2010', medicine_url: 'https://www.ema.europa.eu/old' },
    { category: 'Human', medicine_status: 'Authorised', name_of_medicine: 'No date', marketing_authorisation_date: '', medicine_url: 'https://x' },
  ],
};

export function study(overrides: Record<string, unknown> = {}) {
  return {
    protocolSection: {
      identificationModule: { nctId: 'NCT01234567', briefTitle: ' A Study of Drug X ' },
      statusModule: { overallStatus: 'RECRUITING', startDateStruct: { date: '2025-03' } },
      sponsorCollaboratorsModule: { leadSponsor: { name: 'Acme Pharma', class: 'INDUSTRY' } },
      conditionsModule: { conditions: ['Hepatitis C'] },
      designModule: { phases: ['PHASE1', 'PHASE2'] },
      armsInterventionsModule: {
        interventions: [
          { type: 'DRUG', name: 'Drug X' },
          { type: 'DRUG', name: 'Placebo' },
          { type: 'BEHAVIORAL', name: 'Coaching' },
        ],
      },
      ...overrides,
    },
    derivedSection: { conditionBrowseModule: { meshes: [{ id: 'D006526', term: 'Hepatitis C' }] } },
  };
}
