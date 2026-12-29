import mugImg from '../assets/images/store_mug_salvavidas_1798576134693.jpg';
import tshirtImg from '../assets/images/store_tshirt_salvavidas_1798576134857.jpg';
import notebookImg from '../assets/images/store_notebook_eels_1798576135026.jpg';

export type StoreCategoryId = 'todos' | 'libros' | 'hogar' | 'vestuario' | 'papeleria';

export interface StoreProductVariant {
  id: string;
  labelEs: string;
  labelEn: string;
  priceDeltaCOP?: number;
}

export interface StoreProduct {
  id: string;
  slug: string;
  category: Exclude<StoreCategoryId, 'todos'>;
  categoryLabelEs: string;
  categoryLabelEn: string;
  nameEs: string;
  nameEn: string;
  subtitleEs: string;
  subtitleEn: string;
  descriptionEs: string;
  descriptionEn: string;
  priceCOP: number;
  image: string;
  imageFit?: 'cover' | 'contain';
  imageBackdropClass?: string;
  imageAltEs: string;
  imageAltEn: string;
  availabilityEs: string;
  availabilityEn: string;
  isExample?: boolean;
  detailsEs: string[];
  detailsEn: string[];
  variants: StoreProductVariant[];
  externalUrl?: string;
}

export interface CartItem {
  key: string; // productId::variantId
  productId: string;
  variantId: string;
  variantLabelEs: string;
  variantLabelEn: string;
  nameEs: string;
  nameEn: string;
  unitPriceCOP: number;
  quantity: number;
  image: string;
  imageFit?: 'cover' | 'contain';
  imageBackdropClass?: string;
}

export type DeliveryMethodId = 'pickup' | 'bogota' | 'nacional';

export interface DeliveryOption {
  id: DeliveryMethodId;
  labelEs: string;
  labelEn: string;
  detailEs: string;
  detailEn: string;
  costCOP: number;
  requiresAddress: boolean;
}

export const STORE_CATEGORIES: { id: StoreCategoryId; labelEs: string; labelEn: string }[] = [
  { id: 'todos', labelEs: 'Todos', labelEn: 'All' },
  { id: 'libros', labelEs: 'Libros', labelEn: 'Books' },
  { id: 'hogar', labelEs: 'Hogar', labelEn: 'Home' },
  { id: 'vestuario', labelEs: 'Vestuario', labelEn: 'Apparel' },
  { id: 'papeleria', labelEs: 'Papelería', labelEn: 'Stationery' },
];

export const DELIVERY_OPTIONS: DeliveryOption[] = [
  {
    id: 'pickup',
    labelEs: 'Recoger en la sede',
    labelEn: 'Campus pickup',
    detailEs: 'Av. Calle 24 #72b–30, Bogotá · Sin costo',
    detailEn: 'Av. Calle 24 #72b–30, Bogotá · Free',
    costCOP: 0,
    requiresAddress: false,
  },
  {
    id: 'bogota',
    labelEs: 'Domicilio en Bogotá',
    labelEn: 'Bogotá delivery',
    detailEs: 'Entrega en 2–3 días hábiles',
    detailEn: '2–3 business days delivery',
    costCOP: 10000,
    requiresAddress: true,
  },
  {
    id: 'nacional',
    labelEs: 'Envío nacional (Interrapidísimo)',
    labelEn: 'Nationwide shipping (Interrapidísimo)',
    detailEs: 'Interrapidísimo · 3–5 días hábiles con guía de seguimiento',
    detailEn: 'Interrapidísimo · 3–5 business days with tracking number',
    costCOP: 20000,
    requiresAddress: true,
  },
];

export const INTERRAPIDISIMO_TRACKING_URL = 'https://www3.interrapidisimo.com/SiguetuEnvio/shipment';

export const STORE_PRODUCTS: StoreProduct[] = [
  {
    id: 'libro-salvavidas',
    slug: 'libro-salvavidas',
    category: 'libros',
    categoryLabelEs: 'Libros',
    categoryLabelEn: 'Books',
    nameEs: 'Libro Salvavidas: El Fruto del Espíritu',
    nameEn: 'Salvavidas Book: The Fruit of the Spirit',
    subtitleEs: 'Yuri Arenas Cuervo',
    subtitleEn: 'Yuri Arenas Cuervo',
    descriptionEs:
      'Una guía cercana y edificante sobre cómo el Espíritu Santo nos sostiene en medio de las aguas difíciles y nos forma cada día con Su fruto: amor, gozo, paz, paciencia, benignidad, bondad, fe, mansedumbre y templanza. Los recursos apoyan el proyecto social Lives Saved Project en Bocachica.',
    descriptionEn:
      'A heartfelt guide on how the Holy Spirit sustains us through life’s storms and shapes us daily with His fruit: love, joy, peace, patience, kindness, goodness, faithfulness, gentleness, and self-control. Proceeds support the Lives Saved Project in Bocachica.',
    priceCOP: 45000,
    image: '/assets/aistudio/Untitled_design__3__016a8011.png',
    imageFit: 'contain',
    imageBackdropClass: 'bg-gradient-to-b from-[#eaf2fa] to-[#dce8f5]',
    imageAltEs: 'Libro Salvavidas El Fruto del Espíritu por Yuri Arenas Cuervo',
    imageAltEn: 'Book Salvavidas El Fruto del Espíritu by Yuri Arenas Cuervo',
    availabilityEs: 'Disponible',
    availabilityEn: 'In stock',
    detailsEs: [
      'Autora: Pastora Yuri Arenas Cuervo',
      'Edición en español · Colección Salvavidas',
      'Aporta al proyecto misionero Lives Saved Project en Bocachica',
    ],
    detailsEn: [
      'Author: Pastor Yuri Arenas Cuervo',
      'Spanish edition · Salvavidas Collection',
      'Supports the Lives Saved Project mission in Bocachica',
    ],
    variants: [
      { id: 'blanda', labelEs: 'Tapa blanda', labelEn: 'Paperback' },
      { id: 'dedicada', labelEs: 'Edición dedicada', labelEn: 'Signed edition', priceDeltaCOP: 10000 },
    ],
    externalUrl: 'https://enellugarsantisimo.com/salvavidas/',
  },
  {
    id: 'mugs-salvavidas',
    slug: 'mugs-salvavidas',
    category: 'hogar',
    categoryLabelEs: 'Hogar',
    categoryLabelEn: 'Home',
    nameEs: 'Mugs Salvavidas',
    nameEn: 'Salvavidas Ceramic Mug',
    subtitleEs: 'Cerámica 11 oz · Foto referencial',
    subtitleEn: '11 oz ceramic · Reference photo',
    descriptionEs:
      'Mugs de cerámica de alta resistencia con el sello de la serie Salvavidas, ideales para tus devocionales y mañanas de oración con Dios. Imagen referencial lista para reemplazar por la fotografía real del producto.',
    descriptionEn:
      'Durable ceramic mug featuring the Salvavidas emblem, designed for your daily devotionals and morning prayer moments. Reference image ready to be swapped with the official photo.',
    priceCOP: 28000,
    image: mugImg,
    imageFit: 'cover',
    imageBackdropClass: 'bg-[#edf1f5]',
    imageAltEs: 'Mugs de cerámica Salvavidas (foto referencial)',
    imageAltEn: 'Salvavidas ceramic mug (reference photo)',
    availabilityEs: 'Disponible',
    availabilityEn: 'In stock',
    detailsEs: [
      'Capacidad: 11 oz (325 ml)',
      'Cerámica esmaltada apta para bebidas calientes',
      'Empaque seguro para retiro o envío nacional',
    ],
    detailsEn: [
      'Capacity: 11 oz (325 ml)',
      'Glazed ceramic suitable for hot drinks',
      'Protective packaging for pickup or shipping',
    ],
    variants: [
      { id: 'blanco', labelEs: 'Blanco clásico', labelEn: 'Classic white' },
      { id: 'marino', labelEs: 'Azul marino', labelEn: 'Navy blue', priceDeltaCOP: 2000 },
    ],
  },
  {
    id: 'camiseta-salvavidas',
    slug: 'camiseta-salvavidas',
    category: 'vestuario',
    categoryLabelEs: 'Vestuario',
    categoryLabelEn: 'Apparel',
    nameEs: 'Camiseta Salvavidas',
    nameEn: 'Salvavidas T-Shirt',
    subtitleEs: 'Algodón 100% · Ejemplo',
    subtitleEn: '100% cotton · Sample item',
    descriptionEs:
      'Camiseta unisex de algodón peinado de alto gramaje en azul marino profundo con emblema discreto en el pecho. Producto de ejemplo para visualizar la vitrina de vestuario de la tienda.',
    descriptionEn:
      'Heavyweight combed-cotton unisex t-shirt in deep navy with a minimalist chest emblem. Sample product illustrating the apparel collection.',
    priceCOP: 58000,
    image: tshirtImg,
    imageFit: 'cover',
    imageBackdropClass: 'bg-[#e6eaee]',
    imageAltEs: 'Camiseta azul marino Salvavidas de ejemplo',
    imageAltEn: 'Sample navy Salvavidas t-shirt',
    availabilityEs: 'Producto de ejemplo',
    availabilityEn: 'Sample item',
    isExample: true,
    detailsEs: [
      'Algodón 100% suave y transpirable (200 g)',
      'Corte clásico unisex',
      'Estampado sutil en el pecho de alta duración',
    ],
    detailsEn: [
      '100% soft breathable cotton (200 g)',
      'Classic unisex fit',
      'Durable minimalist chest print',
    ],
    variants: [
      { id: 's', labelEs: 'Talla S', labelEn: 'Size S' },
      { id: 'm', labelEs: 'Talla M', labelEn: 'Size M' },
      { id: 'l', labelEs: 'Talla L', labelEn: 'Size L' },
      { id: 'xl', labelEs: 'Talla XL', labelEn: 'Size XL' },
    ],
  },
  {
    id: 'libreta-devocional',
    slug: 'libreta-devocional',
    category: 'papeleria',
    categoryLabelEs: 'Papelería',
    categoryLabelEn: 'Stationery',
    nameEs: 'Libreta Devocional EELS',
    nameEn: 'EELS Devotional Journal',
    subtitleEs: 'Tapa dura · Ejemplo',
    subtitleEn: 'Hardcover · Sample item',
    descriptionEs:
      'Libreta de tapa dura forrada en tela azul océano con marcador de cinta dorada y papel grueso ideal para apuntes de prédica, gratitud y oración diaria. Producto de ejemplo para completar la colección inicial.',
    descriptionEn:
      'Hardcover linen-bound journal in deep ocean navy with a muted gold ribbon bookmark and thick paper for sermon notes, gratitude, and daily prayer. Sample item.',
    priceCOP: 35000,
    image: notebookImg,
    imageFit: 'cover',
    imageBackdropClass: 'bg-[#eceff3]',
    imageAltEs: 'Libreta devocional de tapa dura azul marino de ejemplo',
    imageAltEn: 'Sample navy hardcover devotional journal',
    availabilityEs: 'Producto de ejemplo',
    availabilityEn: 'Sample item',
    isExample: true,
    detailsEs: [
      'Tamaño A5 (14.8 × 21 cm) · 160 páginas',
      'Papel ahuesado de 100 g que no traspasa la tinta',
      'Cinta separadora en tono dorado mate',
    ],
    detailsEn: [
      'A5 size (14.8 × 21 cm) · 160 pages',
      '100 g cream paper with minimal bleed-through',
      'Muted gold ribbon bookmark',
    ],
    variants: [
      { id: 'rayada', labelEs: 'Hojas rayadas', labelEn: 'Lined pages' },
      { id: 'punteada', labelEs: 'Hojas punteadas', labelEn: 'Dot grid pages' },
    ],
  },
];

export function formatCOP(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(value);
}
