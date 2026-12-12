/**
 * LeafOpen taxonomy registry.
 *
 * The crop/disease names come from the LeafGrid taxonomy the user authored
 * (37 crops). LeafOpen expands the rice section to include the classes the
 * trained bootstrap model can actually recognise, and attaches evidence:
 * measured test metrics, model support level, and public-data coverage.
 *
 * Nothing in this file is a promise. `support` is the gate the UI uses.
 */
import {
  CROPS as BASE_CROPS,
  type CropDef as BaseCropDef,
  type DiseaseClassDef as BaseDiseaseDef,
  type DiseaseClassDef,
} from './leafgrid-taxonomy';

export type PathogenType = DiseaseClassDef['pathogenType'];
export type SupportLevel = 'verified' | 'beta' | 'unsupported';
export type DatasetCoverage = 'strong' | 'partial' | 'gap' | 'none';
export type CropModelStatus = 'live' | 'queued';

export interface MeasuredMetric {
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface LeafClass extends BaseDiseaseDef {
  cropId: string;
  cropLabel: string;
  support: SupportLevel;
  supportNote?: string;
  /** Index in the shipped ONNX model's output tensor, when supported. */
  modelIndex?: number;
  metrics?: MeasuredMetric;
}

export interface Crop extends Omit<BaseCropDef, 'classes'> {
  classes: LeafClass[];
  modelStatus: CropModelStatus;
  coverage: DatasetCoverage;
  datasetNote: string;
  verifiedClasses: number;
  betaClasses: number;
  unsupportedClasses: number;
}

/** Measured on the model author's group-aware held-out set (n=3,984). */
export const RICE_METRICS: Record<string, MeasuredMetric> = {
  'Bacterial Blight': { precision: 0.9811, recall: 0.9845, f1: 0.9828, support: 579 },
  'Bacterial Streak': { precision: 0.8125, recall: 0.8667, f1: 0.8387, support: 15 },
  Bakanae: { precision: 1.0, recall: 1.0, f1: 1.0, support: 15 },
  'Brown Spot': { precision: 0.9717, recall: 0.9763, f1: 0.974, support: 632 },
  'False Smut': { precision: 1.0, recall: 0.9333, f1: 0.9655, support: 15 },
  'Grassy Stunt Virus': { precision: 0.9333, recall: 0.9333, f1: 0.9333, support: 15 },
  Healthy: { precision: 0.9418, recall: 0.9525, f1: 0.9471, support: 442 },
  Hispa: { precision: 0.924, recall: 0.9129, f1: 0.9184, support: 333 },
  'Leaf Blast': { precision: 0.9536, recall: 0.961, f1: 0.9573, support: 513 },
  'Leaf Scald': { precision: 0.9896, recall: 0.9922, f1: 0.9909, support: 385 },
  'Narrow Brown Spot': { precision: 0.9889, recall: 0.9889, f1: 0.9889, support: 269 },
  'Neck Blast': { precision: 1.0, recall: 1.0, f1: 1.0, support: 150 },
  'Ragged Stunt Virus': { precision: 0.9333, recall: 0.9333, f1: 0.9333, support: 15 },
  'Sheath Blight': { precision: 1.0, recall: 0.957, f1: 0.978, support: 93 },
  'Sheath Rot': { precision: 1.0, recall: 0.5333, f1: 0.6957, support: 15 },
  'Stem Rot': { precision: 1.0, recall: 1.0, f1: 1.0, support: 15 },
  Tungro: { precision: 1.0, recall: 1.0, f1: 1.0, support: 483 },
};

export const RICE_MODEL = {
  id: 'rice-v1',
  name: 'Rice Bootstrap v1',
  version: '1.0.0',
  architecture: 'EfficientNet-B0',
  parameters: '4.03M',
  fileSizeBytes: 16_580_000,
  license: 'Apache-2.0',
  source: 'Huyt/rice-leaf-disease-efficientnet-b0',
  sourceUrl: 'https://huggingface.co/Huyt/rice-leaf-disease-efficientnet-b0',
  inputSize: 224,
  labels: [
    'Bacterial Blight',
    'Bacterial Streak',
    'Bakanae',
    'Brown Spot',
    'False Smut',
    'Grassy Stunt Virus',
    'Healthy',
    'Hispa',
    'Leaf Blast',
    'Leaf Scald',
    'Narrow Brown Spot',
    'Neck Blast',
    'Ragged Stunt Virus',
    'Sheath Blight',
    'Sheath Rot',
    'Stem Rot',
    'Tungro',
  ],
  heldOutAccuracy: 0.9709,
  heldOutMacroF1: 0.9473,
  heldOutImages: 3984,
  role: 'Bootstrap classifier. LeafOpen field-trained checkpoint replaces it after validation.',
} as const;

type RiceClassSpec = {
  id: string;
  label: string;
  pathogenType: PathogenType;
  causalAgent: string;
  visualMarkers: string;
  modelLabel: string;
  supportNote?: string;
};

/** Every class the bootstrap model can output, mapped to our taxonomy ids. */
const RICE_CLASS_SPECS: RiceClassSpec[] = [
  {
    id: 'bacterial_leaf_blight',
    label: 'Bacterial Leaf Blight',
    pathogenType: 'bacterial',
    causalAgent: 'Xanthomonas oryzae pv. oryzae',
    visualMarkers:
      'Water-soaked yellow-to-straw stripes starting at leaf tips/margins with wavy borders and milky bacterial ooze in morning dew.',
    modelLabel: 'Bacterial Blight',
  },
  {
    id: 'bacterial_streak',
    label: 'Bacterial Leaf Streak',
    pathogenType: 'bacterial',
    causalAgent: 'Xanthomonas oryzae pv. oryzicola',
    visualMarkers:
      'Narrow water-soaked streaks between veins that turn translucent amber, with yellow bacterial ooze on the surface.',
    modelLabel: 'Bacterial Streak',
    supportNote: 'Rare class in the training set (15 held-out images). Treated as beta until field validation.',
  },
  {
    id: 'bakanae',
    label: 'Bakanae',
    pathogenType: 'fungal',
    causalAgent: 'Fusarium fujikuroi',
    visualMarkers:
      'Abnormally tall, lanky pale-green seedlings; stem base turns brown and may rot. Leaves alone are not reliably diagnostic.',
    modelLabel: 'Bakanae',
    supportNote: 'Whole-plant disease. Leaf-only photos are ambiguous; photograph the stem base and whole seedling.',
  },
  {
    id: 'brown_spot',
    label: 'Brown Spot',
    pathogenType: 'fungal',
    causalAgent: 'Bipolaris oryzae',
    visualMarkers:
      'Circular to oval dark-brown spots scattered across the blade, often with a distinct yellow chlorotic halo and gray center.',
    modelLabel: 'Brown Spot',
  },
  {
    id: 'false_smut',
    label: 'False Smut',
    pathogenType: 'fungal',
    causalAgent: 'Ustilaginoidea virens',
    visualMarkers:
      'Velvety orange-green spore balls replacing individual grains on the panicle. Not a leaf disease.',
    modelLabel: 'False Smut',
    supportNote: 'Panicle disease. Photograph the infected grain head, not a single leaf.',
  },
  {
    id: 'grassy_stunt_virus',
    label: 'Grassy Stunt Virus',
    pathogenType: 'viral',
    causalAgent: 'Rice grassy stunt virus (planthopper-vectored)',
    visualMarkers:
      'Severe stunting with short, narrow, erect pale-green leaves and excessive tillering.',
    modelLabel: 'Grassy Stunt Virus',
    supportNote: 'Rare class in the training set (15 held-out images). Treated as beta.',
  },
  {
    id: 'healthy',
    label: 'Healthy',
    pathogenType: 'healthy',
    causalAgent: 'None',
    visualMarkers:
      'Uniform deep-to-medium green rice lamina with intact margins, parallel veins, and no necrotic or chlorotic lesions.',
    modelLabel: 'Healthy',
  },
  {
    id: 'hispa',
    label: 'Hispa (Leaf Beetle)',
    pathogenType: 'pest',
    causalAgent: 'Dicladispa armigera',
    visualMarkers:
      'Translucent white parallel scraping streaks along leaf veins where the upper epidermis is chewed away, leaving papery patches.',
    modelLabel: 'Hispa',
  },
  {
    id: 'blast',
    label: 'Leaf Blast',
    pathogenType: 'fungal',
    causalAgent: 'Magnaporthe oryzae',
    visualMarkers:
      'Spindle- or diamond-shaped lesions with gray-white centers, dark brown margins, and pointed ends.',
    modelLabel: 'Leaf Blast',
  },
  {
    id: 'leaf_scald',
    label: 'Leaf Scald',
    pathogenType: 'fungal',
    causalAgent: 'Rhynchosporium oryzae (Microdochium oryzae)',
    visualMarkers:
      'Pale green-gray lesions with reddish-brown margins, often showing concentric zonation and starting at leaf tips.',
    modelLabel: 'Leaf Scald',
  },
  {
    id: 'leaf_smut',
    label: 'Leaf Smut',
    pathogenType: 'fungal',
    causalAgent: 'Entyloma oryzae',
    visualMarkers:
      'Numerous small, angular, slightly raised black-to-dark-brown sori scattered evenly on both leaf surfaces.',
    modelLabel: 'Leaf Smut',
    supportNote:
      'Not shipped: the public training set labelled blast images as leaf smut (1,460/1,500 conflicted). Collect verified images before enabling.',
  },
  {
    id: 'narrow_brown_spot',
    label: 'Narrow Brown Spot',
    pathogenType: 'fungal',
    causalAgent: 'Sphaerulina oryzina (Cercospora janseana)',
    visualMarkers:
      'Short, linear, narrow reddish-brown streaks strictly parallel to leaf veins (1-1.5 mm wide), lacking prominent yellow halos.',
    modelLabel: 'Narrow Brown Spot',
  },
  {
    id: 'neck_blast',
    label: 'Neck Blast',
    pathogenType: 'fungal',
    causalAgent: 'Magnaporthe oryzae',
    visualMarkers:
      'Brown-black necrosis at the panicle neck; the grain head collapses or breaks over. Not a leaf disease.',
    modelLabel: 'Neck Blast',
    supportNote: 'Panicle-neck disease. Photograph the neck of the grain head.',
  },
  {
    id: 'ragged_stunt_virus',
    label: 'Ragged Stunt Virus',
    pathogenType: 'viral',
    causalAgent: 'Rice ragged stunt virus (brown planthopper-vectored)',
    visualMarkers:
      'Ragged, twisted leaf margins, shortened internodes, and stunted plants with dark-green blades.',
    modelLabel: 'Ragged Stunt Virus',
    supportNote: 'Rare class in the training set (15 held-out images). Treated as beta.',
  },
  {
    id: 'sheath_blight',
    label: 'Sheath Blight',
    pathogenType: 'fungal',
    causalAgent: 'Rhizoctonia solani',
    visualMarkers:
      'Large irregular greenish-gray water-soaked lesions with dark brown borders on lower leaf sheaths and blades ("rattlesnake skin" band pattern).',
    modelLabel: 'Sheath Blight',
  },
  {
    id: 'sheath_rot',
    label: 'Sheath Rot',
    pathogenType: 'fungal',
    causalAgent: 'Sarocladium oryzae',
    visualMarkers:
      'Oblong brown lesions on the upper leaf sheath enclosing the panicle, with white powdery growth and rotting grain head.',
    modelLabel: 'Sheath Rot',
    supportNote: 'Recall is weak (0.53 on 15 held-out images). Treated as beta and routed to review when uncertain.',
  },
  {
    id: 'stem_rot',
    label: 'Stem Rot',
    pathogenType: 'fungal',
    causalAgent: 'Magnaporthe salvinii / Nakataea sigmoidea',
    visualMarkers:
      'Black lesions at the stem base, weakened culms, and dead tillers. Leaves alone are not diagnostic.',
    modelLabel: 'Stem Rot',
    supportNote: 'Stem-base disease. Photograph the lower stem and crown.',
  },
  {
    id: 'tungro',
    label: 'Tungro',
    pathogenType: 'viral',
    causalAgent: 'Rice tungro bacilliform & spherical viruses',
    visualMarkers:
      'Bright yellow-to-orange-yellow leaf discoloration starting from leaf tips, mottled/twisted young leaves, and severe plant stunting.',
    modelLabel: 'Tungro',
  },
];

function supportFor(spec: RiceClassSpec): SupportLevel {
  if (!spec.modelLabel || spec.id === 'leaf_smut') return 'unsupported';
  const m = RICE_METRICS[spec.modelLabel];
  if (!m) return 'unsupported';
  if (m.support >= 30 && m.f1 >= 0.85) return 'verified';
  return 'beta';
}

function riceClass(spec: RiceClassSpec): LeafClass {
  const label = spec.modelLabel;
  const metrics = RICE_METRICS[label];
  const supported = spec.id !== 'leaf_smut';
  return {
    id: spec.id,
    label: spec.label,
    pathogenType: spec.pathogenType,
    causalAgent: spec.causalAgent,
    visualMarkers: spec.visualMarkers,
    cropId: 'rice',
    cropLabel: 'Rice',
    support: supportFor(spec),
    supportNote: spec.supportNote,
    modelIndex: supported ? RICE_MODEL.labels.indexOf(label as (typeof RICE_MODEL.labels)[number]) : undefined,
    metrics,
  };
}

const DATASET_INFO: Record<string, { coverage: DatasetCoverage; note: string }> = {
  banana: { coverage: 'strong', note: 'BananaLSD (937 leaf images / 4 classes), Mafi et al. (777 / 7), Multi-Crop (8,523).' },
  bean: { coverage: 'partial', note: 'Zenodo field sets cover anthracnose and rust; bacterial and viral classes are thin.' },
  bitter_gourd: { coverage: 'partial', note: '1,383 raw field images (3 classes) plus OLID I stress images.' },
  black_gram: { coverage: 'partial', note: '4,038 field images across 5 classes (Mendeley, CC BY 4.0).' },
  bottle_gourd: { coverage: 'strong', note: '1,803 field images, 1,102-image set, plus OLID I; up to 8 classes.' },
  cauliflower: { coverage: 'partial', note: '335-image 5-class set plus 1,598-image set and Multi-Crop; clubroot/black rot missing.' },
  chili: { coverage: 'strong', note: '8,814 + 1,856 + 2,000 field images; 5-6 classes.' },
  cotton: { coverage: 'strong', note: '1,711 / 4 and 1,373 / 5 field sets; licence needs confirmation for redistribution.' },
  cucumber: { coverage: 'partial', note: '2,159 + 500 field images; named downy/powdery classes are thin.' },
  eggplant: { coverage: 'strong', note: '3,300 + 2,944 field images, 5 classes, plus OLID I.' },
  groundnut: { coverage: 'partial', note: '~8,959 field images for 4 foliar classes; stem rot and bud necrosis missing.' },
  guava: { coverage: 'strong', note: 'GLDD (2,542 / 5) and a 989-image 5-class set.' },
  jackfruit: { coverage: 'strong', note: '8,000 / 8, plus 2,020 and 1,843-image field sets.' },
  jute: { coverage: 'strong', note: 'Harvard Dataverse 1,390 / 5 (CC0), plus 900-image set.' },
  lemon: { coverage: 'strong', note: '17,609 / 18 field set; strongest class breadth in the audit.' },
  litchi: { coverage: 'strong', note: 'BDLitchi 11,094 / 11 (CC BY 4.0), plus 4,001-image set.' },
  maize: { coverage: 'strong', note: 'PlantVillage lab base + CD&S field set (2,112 raw) + 2,355 field images.' },
  malabar_spinach: { coverage: 'partial', note: '3,006 / 5 field set plus a 603-image set.' },
  mango: { coverage: 'strong', note: 'MangoLeafBD 4,000 / 8 field images; non-commercial Kaggle copy, CC BY Mendeley copy.' },
  moringa: { coverage: 'partial', note: 'MoringaLeafNet 2,817 / 4; 3 disease classes.' },
  mustard: { coverage: 'partial', note: 'HDMLS (2,889 raw / 4 classes) access unconfirmed; pest severity set available.' },
  okra: { coverage: 'strong', note: '1,500 / 5 and 1,082 / 3 field sets, plus OLID I.' },
  papaya: { coverage: 'partial', note: '2,500 / 4 field set; ringspot virus coverage unverified.' },
  potato: { coverage: 'strong', note: 'PlantVillage base, 3,500-image 7-class field set, Irish potato field set.' },
  pumpkin: { coverage: 'partial', note: '2,000 / 4 and 1,492 / 4 field sets.' },
  rice: { coverage: 'strong', note: 'Paddy Doctor 16,225 / 13, 6-class AgML set, 1,701 / 8, BRRI 1,426 / 9, UCI 120.' },
  ridge_gourd: { coverage: 'partial', note: '1,056 images for downy mildew + healthy; other classes thin. OLID I adds stress labels.' },
  snake_gourd: { coverage: 'partial', note: 'Only OLID I multi-label stress images; per-class counts unverified.' },
  sponge_gourd: { coverage: 'strong', note: '5-class set, 1,228 disease images, 6,166-image set.' },
  sugarcane: { coverage: 'partial', note: '2,569 / 5 and 2,521 / 5 field sets; grassy shoot and smut missing.' },
  tomato: { coverage: 'strong', note: 'PlantVillage 18,160 + 2,995 / 7, 1,007 / 8, 731 / 6 field sets + OLID I.' },
  wheat: { coverage: 'strong', note: 'UIFWDD 19,160 full / 5 (999 public), 14,528 / 5, 1,603 / 5.' },
  zucchini: { coverage: 'partial', note: 'Agri-Vision4 classes not independently verified; 186-image set.' },
  cabbage: { coverage: 'partial', note: '499 / 5 field set; black rot, clubroot, downy mildew missing.' },
  radish: { coverage: 'strong', note: '2,801 / 5 + Multi-Crop ~2,739 + 6-class BD-PlantDX set.' },
  turnip: { coverage: 'partial', note: '480 images, 2 disease classes (Alternaria, black rot) only.' },
  yardlong_bean: { coverage: 'gap', note: 'No public disease-labelled leaf dataset found. Needs targeted collection.' },
};

function buildCrops(): Crop[] {
  return BASE_CROPS.map((crop) => {
    let classes: LeafClass[];
    if (crop.id === 'rice') {
      // Replace the 9-class base rice list with the 18-class model-aligned list.
      classes = RICE_CLASS_SPECS.map(riceClass);
    } else {
      classes = crop.classes.map((c) => ({
        ...c,
        cropId: crop.id,
        cropLabel: crop.label,
        support: 'unsupported' as const,
        supportNote: 'No validated model for this crop yet. Image is kept, quality-checked and queued for manual labelling.',
      }));
    }
    const info = DATASET_INFO[crop.id] ?? { coverage: 'none' as const, note: 'Not surveyed.' };
    return {
      ...crop,
      classes,
      modelStatus: crop.id === 'rice' ? ('live' as const) : ('queued' as const),
      coverage: info.coverage,
      datasetNote: info.note,
      verifiedClasses: classes.filter((c) => c.support === 'verified').length,
      betaClasses: classes.filter((c) => c.support === 'beta').length,
      unsupportedClasses: classes.filter((c) => c.support === 'unsupported').length,
    };
  });
}

export const CROPS: Crop[] = buildCrops();
export const CROPS_BY_ID = new Map(CROPS.map((c) => [c.id, c]));
export const ALL_CLASSES: LeafClass[] = CROPS.flatMap((c) => c.classes);
export const TOTAL_CLASSES = ALL_CLASSES.length;
export const TOTAL_CROPS = CROPS.length;
export const LIVE_CROPS = CROPS.filter((c) => c.modelStatus === 'live').length;
export const VERIFIED_CLASSES = ALL_CLASSES.filter((c) => c.support === 'verified').length;
export const BETA_CLASSES = ALL_CLASSES.filter((c) => c.support === 'beta').length;

export function getCrop(id: string): Crop | undefined {
  return CROPS_BY_ID.get(id);
}

export function getClass(cropId: string, classId: string): LeafClass | undefined {
  return CROPS_BY_ID.get(cropId)?.classes.find((c) => c.id === classId);
}

export function findClassByModelLabel(label: string): LeafClass | undefined {
  const index = RICE_MODEL.labels.indexOf(label as (typeof RICE_MODEL.labels)[number]);
  if (index < 0) return undefined;
  return ALL_CLASSES.find((c) => c.cropId === 'rice' && c.modelIndex === index);
}

export function supportLabel(support: SupportLevel): string {
  if (support === 'verified') return 'Verified';
  if (support === 'beta') return 'Beta';
  return 'Not supported';
}

export function coverageLabel(coverage: DatasetCoverage): string {
  switch (coverage) {
    case 'strong':
      return 'Strong public data';
    case 'partial':
      return 'Partial public data';
    case 'gap':
      return 'Data gap';
    default:
      return 'Not surveyed';
  }
}

export type { BaseCropDef, BaseDiseaseDef };
