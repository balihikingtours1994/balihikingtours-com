export type DesignPresetId =
  | 'default'
  | 'airbnb'
  | 'getyourguide'
  | 'klook'
  | 'apple-cupertino'
  | 'apple-glass'
  | 'apple-titanium'
  | 'apple-minimal'
  | 'aman-resort'
  | 'nordic-coast'
  | 'sunset-bali'
  | 'joyful-sunrise'
  | 'joyful-sky'
  | 'joyful-tropic'
  | 'voyager-app';

export type LayoutTemplateId =
  | 'original'
  | 'airbnb'
  | 'getyourguide'
  | 'klook'
  | 'apple'
  | 'editorial'
  | 'joyful'
  | 'voyager';

export type HeroStyleId =
  | 'preset'
  | 'original-slider'
  | 'klook-overlap'
  | 'airbnb-spotlight'
  | 'gyg-maritime'
  | 'apple-keynote'
  | 'editorial-split'
  | 'bento-mosaic'
  | 'story-cards'
  | 'joyful-canvas';

export type SearchBarStyleId =
  | 'preset'
  | 'classic-pill'
  | 'airbnb-multi'
  | 'klook-floating'
  | 'apple-glass'
  | 'editorial-line'
  | 'destination-chips'
  | 'compact-inline'
  | 'joyful-soft';

export interface HeroStyleOption {
  id: HeroStyleId;
  name: string;
  badge: string;
  description: string;
}

export interface SearchBarStyleOption {
  id: SearchBarStyleId;
  name: string;
  badge: string;
  description: string;
}

export const HERO_STYLE_OPTIONS: HeroStyleOption[] = [
  {
    id: 'preset',
    name: 'Preset Default Hero',
    badge: 'Auto',
    description: 'Uses the signature hero layout built into your selected design preset.',
  },
  {
    id: 'original-slider',
    name: 'Full-Width Cinematic Slider',
    badge: 'Classic',
    description: 'Immersive widescreen photo banner with smooth transitions, dual CTAs, and integrated search.',
  },
  {
    id: 'klook-overlap',
    name: 'App Card + Overlapping Search',
    badge: 'Mobile App',
    description: 'Compact rounded photo card with an elevated search box overlapping the bottom edge.',
  },
  {
    id: 'airbnb-spotlight',
    name: 'Search-First + Photo Spotlight',
    badge: 'Marketplace',
    description: 'Leads with top search bar and category tabs above a rounded featured experience banner.',
  },
  {
    id: 'gyg-maritime',
    name: 'Excursion Search + Trust Bar',
    badge: 'Conversion',
    description: 'High-contrast photo hero with bold search bar and a 3-point traveler assurance strip.',
  },
  {
    id: 'apple-keynote',
    name: 'Centered Keynote + Framed Cinema',
    badge: 'Apple Feel',
    description: 'Centered display typography and twin action pills above a widescreen framed showcase.',
  },
  {
    id: 'editorial-split',
    name: '50/50 Luxury Magazine Split',
    badge: 'Editorial',
    description: 'Asymmetric two-column layout pairing serene editorial typography with a portrait photo frame.',
  },
  {
    id: 'bento-mosaic',
    name: 'Island Bento Mosaic',
    badge: 'Modern Grid',
    description: 'Multi-panel Bento grid combining your headline, search bar, and live featured tour cards.',
  },
  {
    id: 'story-cards',
    name: 'Interactive Destination Story Cards',
    badge: 'Swipeable',
    description: 'Hero header paired with horizontal swipeable portrait story cards of top Bali experiences.',
  },
  {
    id: 'joyful-canvas',
    name: 'Joyful Borderless Editorial',
    badge: 'Joyful',
    description: 'Warm sunlit canvas, bold two-tone headlines, playful hand-drawn color marks, and zero harsh boxes.',
  },
];

export const SEARCH_BAR_STYLE_OPTIONS: SearchBarStyleOption[] = [
  {
    id: 'preset',
    name: 'Preset Default Search',
    badge: 'Auto',
    description: 'Matches the native search bar style of your active design preset.',
  },
  {
    id: 'classic-pill',
    name: 'Elevated Classic Pill',
    badge: 'Balitrava',
    description: 'Full-rounded white search capsule with soft elevation shadow and bold action button.',
  },
  {
    id: 'airbnb-multi',
    name: 'Multi-Segment Pill (Where · When)',
    badge: 'Airbnb',
    description: 'Segmented marketplace search pill with Where in Bali, Any Date divider, and circular CTA.',
  },
  {
    id: 'klook-floating',
    name: 'App Card Search Box',
    badge: 'Klook',
    description: 'Clean rounded-2xl app search card with accent icon and solid action button.',
  },
  {
    id: 'apple-glass',
    name: 'Frosted Liquid Glass Bar',
    badge: 'Apple',
    description: 'Translucent backdrop-blur search capsule with subtle hairline border and pill button.',
  },
  {
    id: 'editorial-line',
    name: 'Minimalist Underlined Prompt',
    badge: 'Luxury',
    description: 'Architectural bottom-border search input with refined uppercase Explore trigger.',
  },
  {
    id: 'destination-chips',
    name: 'Search + Quick Destination Tags',
    badge: 'Guided',
    description: 'Search bar paired with one-tap popular Bali destination tags (Ubud, Nusa Penida, Uluwatu, Batur).',
  },
  {
    id: 'compact-inline',
    name: 'Compact App Action Bar',
    badge: 'Minimal',
    description: 'Streamlined single-row mobile-friendly search bar with quick filter trigger.',
  },
  {
    id: 'joyful-soft',
    name: 'Sunlit Borderless Search',
    badge: 'Joyful',
    description: 'Airy borderless search bar with dashed underline, playful color dot, and pill go button.',
  },
];

export type PresetCategory =
  | 'Original'
  | 'Travel Marketplace'
  | 'Apple Inspired'
  | 'Editorial Luxury'
  | 'Joyful Design';

export interface DesignPreset {
  id: DesignPresetId;
  layoutTemplate: LayoutTemplateId;
  layoutBadge: string;
  layoutSummary: string;
  name: string;
  category: PresetCategory;
  tagline: string;
  description: string;
  isDark?: boolean;
  colors: {
    primary: string;
    primaryHover: string;
    secondary: string;
    background: string;
    surface: string;
    card: string;
    border: string;
    ink: string;
    muted: string;
  };
  fonts: {
    heading: string;
    body: string;
  };
  shape: {
    cardRadius: string;
    buttonRadius: string;
    headerStyle: 'solid' | 'glass' | 'floating' | 'minimal';
    cardElevation: 'border' | 'soft-shadow' | 'glass' | 'elevated';
  };
  mobileStyle: {
    navStyle: 'classic' | 'floating-dock' | 'apple-glass' | 'minimal';
  };
}

export const DESIGN_PRESETS: DesignPreset[] = [
  {
    id: 'default',
    layoutTemplate: 'original',
    layoutBadge: 'Original Layout',
    layoutSummary: 'Full-width hero slider, classic top utility bar & warm editorial tour cards',
    name: 'Balitrava Original (Default)',
    category: 'Original',
    tagline: 'Existing warm editorial design',
    description:
      'Preserves your exact current Balitrava design with warm ivory canvas, jungle green headings, amber accents, and Fraunces typography.',
    colors: {
      primary: '#B86B1E',
      primaryHover: '#9E5A17',
      secondary: '#163326',
      background: '#FAF7F2',
      surface: '#F3EDE2',
      card: '#FFFFFF',
      border: '#E6DDD0',
      ink: '#15231C',
      muted: '#5A6760',
    },
    fonts: {
      heading: 'Fraunces',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'solid',
      cardElevation: 'border',
    },
    mobileStyle: {
      navStyle: 'classic',
    },
  },
  {
    id: 'airbnb',
    layoutTemplate: 'airbnb',
    layoutBadge: 'Airbnb Layout',
    layoutSummary: 'Floating pill search bar, horizontal icon-tab categories & borderless square photo cards',
    name: 'Airbnb Experiences',
    category: 'Travel Marketplace',
    tagline: 'Photo-first discovery & floating pill search',
    description:
      'True Airbnb layout: floating search pill header, icon-tab category scroller with active underline, borderless square photo-first cards, and clean minimal mobile tab bar.',
    colors: {
      primary: '#FF385C',
      primaryHover: '#E31C5F',
      secondary: '#222222',
      background: '#FFFFFF',
      surface: '#F7F7F7',
      card: '#FFFFFF',
      border: '#EBEBEB',
      ink: '#222222',
      muted: '#595959',
    },
    fonts: {
      heading: 'Plus Jakarta Sans',
      body: 'DM Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'solid',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'minimal',
    },
  },
  {
    id: 'getyourguide',
    layoutTemplate: 'getyourguide',
    layoutBadge: 'GetYourGuide Layout',
    layoutSummary: 'Hero search banner, maritime trust assurance strip & structured excursion cards',
    name: 'GetYourGuide Explorer',
    category: 'Travel Marketplace',
    tagline: 'Excursion marketplace hero & structured spec cards',
    description:
      'High-trust excursion marketplace template with bold search hero, 3-pillar trust assurance strip, structured cards with activity kickers, and crisp rating & price footers.',
    colors: {
      primary: '#FF5533',
      primaryHover: '#E04222',
      secondary: '#1A2B49',
      background: '#FFFFFF',
      surface: '#F5F7FA',
      card: '#FFFFFF',
      border: '#DCE3EB',
      ink: '#1A2B49',
      muted: '#545A6B',
    },
    fonts: {
      heading: 'Outfit',
      body: 'DM Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'solid',
      cardElevation: 'border',
    },
    mobileStyle: {
      navStyle: 'classic',
    },
  },
  {
    id: 'klook',
    layoutTemplate: 'klook',
    layoutBadge: 'Klook App Layout',
    layoutSummary: 'Compact banner, overlapping search card, quick-category icon tiles & 2-col mobile grid',
    name: 'Klook Mobile-First',
    category: 'Travel Marketplace',
    tagline: 'App-style discovery tiles & 2-column mobile grid',
    description:
      'Klook-inspired mobile-app architecture with compact rounded hero banner, overlapping search bar, colorful quick-launch category tiles, and dense 2-column mobile cards.',
    colors: {
      primary: '#FF5B00',
      primaryHover: '#E04E00',
      secondary: '#222222',
      background: '#F7F7F7',
      surface: '#FFF4EC',
      card: '#FFFFFF',
      border: '#EAEAEA',
      ink: '#212121',
      muted: '#59606B',
    },
    fonts: {
      heading: 'Manrope',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'solid',
      cardElevation: 'elevated',
    },
    mobileStyle: {
      navStyle: 'classic',
    },
  },
  {
    id: 'apple-cupertino',
    layoutTemplate: 'apple',
    layoutBadge: 'Apple Keynote Layout',
    layoutSummary: 'Centered keynote hero, widescreen showcase, Bento spotlight & floating glass dock',
    name: 'Apple Cupertino Light',
    category: 'Apple Inspired',
    tagline: 'Centered keynote hero & Bento showcase',
    description:
      'Modern Apple product showcase architecture with centered display typography, framed widescreen showcase, Bento spotlight layout, segmented controls, and floating glass dock.',
    colors: {
      primary: '#0071E3',
      primaryHover: '#005BB5',
      secondary: '#1D1D1F',
      background: '#F5F5F7',
      surface: '#EFEFF2',
      card: '#FFFFFF',
      border: '#E5E5EA',
      ink: '#1D1D1F',
      muted: '#59595E',
    },
    fonts: {
      heading: 'System Apple',
      body: 'System Apple',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'glass',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'apple-glass',
    },
  },
  {
    id: 'apple-glass',
    layoutTemplate: 'apple',
    layoutBadge: 'Apple Glass Bento',
    layoutSummary: 'Frosted liquid-glass keynote hero, translucent Bento cards & floating pill mobile dock',
    name: 'Apple Liquid Glass',
    category: 'Apple Inspired',
    tagline: 'Translucent glass Bento & floating pill dock',
    description:
      'Next-gen iOS frosted glass template with airy sky-mist canvas, translucent Bento showcase cards, floating frosted mobile pill dock, and vibrant sapphire accents.',
    colors: {
      primary: '#2563EB',
      primaryHover: '#1D4ED8',
      secondary: '#0F172A',
      background: '#F1F5FB',
      surface: '#E6EEF8',
      card: 'rgba(255, 255, 255, 0.86)',
      border: '#D6E2F0',
      ink: '#0F172A',
      muted: '#5B6B82',
    },
    fonts: {
      heading: 'Urbanist',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'glass',
      cardElevation: 'glass',
    },
    mobileStyle: {
      navStyle: 'floating-dock',
    },
  },
  {
    id: 'apple-titanium',
    layoutTemplate: 'apple',
    layoutBadge: 'Apple Pro Dark Layout',
    layoutSummary: 'Obsidian dark keynote hero, titanium Bento spotlight & luminous floating mobile dock',
    name: 'Apple Titanium Pro (Dark)',
    category: 'Apple Inspired',
    tagline: 'Dark keynote showcase & brushed titanium Bento',
    description:
      'Flagship Apple Pro dark template with deep obsidian canvas, centered keynote hero, studio titanium Bento spotlight, frosted dark navigation, and luminous sapphire actions.',
    isDark: true,
    colors: {
      primary: '#2997FF',
      primaryHover: '#0077ED',
      secondary: '#F5F5F7',
      background: '#0B0C0E',
      surface: '#16181D',
      card: '#181A20',
      border: '#2B2F3A',
      ink: '#F5F5F7',
      muted: '#9CA3AF',
    },
    fonts: {
      heading: 'Outfit',
      body: 'Manrope',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'glass',
      cardElevation: 'border',
    },
    mobileStyle: {
      navStyle: 'floating-dock',
    },
  },
  {
    id: 'apple-minimal',
    layoutTemplate: 'apple',
    layoutBadge: 'Apple Minimal Layout',
    layoutSummary: 'Stark white keynote hero, monochrome Bento cards & crisp segmented tabs',
    name: 'Apple Pure Monochrome',
    category: 'Apple Inspired',
    tagline: 'Gallery-white keynote & monochrome Bento',
    description:
      'Ultra-clean minimalist flagship store template with stark white canvas, Apple keynote hero, monochrome Bento spotlight, jet-black pill CTAs, and modern grotesk headings.',
    colors: {
      primary: '#111111',
      primaryHover: '#2B2B2B',
      secondary: '#18181B',
      background: '#FFFFFF',
      surface: '#F4F4F5',
      card: '#FFFFFF',
      border: '#E4E4E7',
      ink: '#111111',
      muted: '#595962',
    },
    fonts: {
      heading: 'Bricolage Grotesque',
      body: 'DM Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'minimal',
      cardElevation: 'border',
    },
    mobileStyle: {
      navStyle: 'minimal',
    },
  },
  {
    id: 'aman-resort',
    layoutTemplate: 'editorial',
    layoutBadge: 'Editorial Split Layout',
    layoutSummary: 'Asymmetric 50/50 luxury split hero, hairline index & tall 4:5 portrait cards',
    name: 'Aman Sanctuary Luxury',
    category: 'Editorial Luxury',
    tagline: 'Asymmetric resort split hero & tall portrait gallery',
    description:
      'Quiet five-star Bali resort template featuring an asymmetric 50/50 split hero, hairline category index, tall 4:5 architectural portrait cards, and numbered editorial pillars.',
    colors: {
      primary: '#9C7A4C',
      primaryHover: '#82643B',
      secondary: '#231F1B',
      background: '#F6F3EE',
      surface: '#ECE6DC',
      card: '#FDFBF8',
      border: '#DDD4C6',
      ink: '#231F1B',
      muted: '#595148',
    },
    fonts: {
      heading: 'Cormorant Garamond',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '8px',
      buttonRadius: '6px',
      headerStyle: 'minimal',
      cardElevation: 'border',
    },
    mobileStyle: {
      navStyle: 'minimal',
    },
  },
  {
    id: 'nordic-coast',
    layoutTemplate: 'editorial',
    layoutBadge: 'Nordic Gallery Layout',
    layoutSummary: 'Airy asymmetric coastal hero, minimal hairline nav & tall editorial gallery frames',
    name: 'Nordic Coastal Air',
    category: 'Editorial Luxury',
    tagline: 'Scandinavian split hero & airy portrait frames',
    description:
      'Calm Scandinavian travel editorial template with split coastal hero, generous whitespace, hairline category index, and tall 4:5 gallery frames.',
    colors: {
      primary: '#0F5C5C',
      primaryHover: '#0A4545',
      secondary: '#132A2E',
      background: '#F8FAFB',
      surface: '#EDF3F4',
      card: '#FFFFFF',
      border: '#D9E4E6',
      ink: '#132A2E',
      muted: '#577075',
    },
    fonts: {
      heading: 'Fraunces',
      body: 'Manrope',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'solid',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'apple-glass',
    },
  },
  {
    id: 'sunset-bali',
    layoutTemplate: 'editorial',
    layoutBadge: 'Boutique Magazine Layout',
    layoutSummary: 'Golden-hour split magazine hero, editorial index & portrait collection grid',
    name: 'Bali Golden Hour',
    category: 'Editorial Luxury',
    tagline: 'Boutique magazine split hero & portrait collection',
    description:
      'Sun-drenched island magazine template combining an asymmetric golden-hour split hero, tall portrait collection cards, warm sand canvas, and Playfair editorial display type.',
    colors: {
      primary: '#D94E2A',
      primaryHover: '#B93E1E',
      secondary: '#1F1916',
      background: '#FBF8F3',
      surface: '#F6ECE2',
      card: '#FFFFFF',
      border: '#E9D9CA',
      ink: '#1F1916',
      muted: '#5E4F46',
    },
    fonts: {
      heading: 'Playfair Display',
      body: 'DM Sans',
    },
    shape: {
      cardRadius: '10px',
      buttonRadius: '8px',
      headerStyle: 'solid',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'classic',
    },
  },
  {
    id: 'joyful-sunrise',
    layoutTemplate: 'joyful',
    layoutBadge: 'Joyful Sunrise Layout',
    layoutSummary: 'Borderless warm cream canvas, two-tone bold headlines, dashed dividers & playful icons',
    name: 'Day to Day Sunrise',
    category: 'Joyful Design',
    tagline: 'Sunlit borderless reading & joyful two-tone type',
    description:
      'Joyful, calm editorial layout with sunlit cream canvas, bold two-tone typography, zero stiff card borders, subtle dashed dividers, and cheerful illustrated accents.',
    colors: {
      primary: '#F05D23',
      primaryHover: '#D84B14',
      secondary: '#181816',
      background: '#FBF9F4',
      surface: '#F6EFE2',
      card: '#FFFDF9',
      border: '#E6DFD1',
      ink: '#181816',
      muted: '#59554E',
    },
    fonts: {
      heading: 'Plus Jakarta Sans',
      body: 'DM Sans',
    },
    shape: {
      cardRadius: '14px',
      buttonRadius: '9999px',
      headerStyle: 'minimal',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'floating-dock',
    },
  },
  {
    id: 'joyful-sky',
    layoutTemplate: 'joyful',
    layoutBadge: 'Joyful Sparkle Layout',
    layoutSummary: 'Cheerful cobalt & sunny gold accents, open borderless flow & bold expressive type',
    name: 'Cobalt Sparkle Joy',
    category: 'Joyful Design',
    tagline: 'Playful cobalt, sunny crescent & open reading rhythm',
    description:
      'Fun, upbeat storybook storefront pairing bright cobalt blue and warm sunshine accents with open borderless cards, dashed rules, and expressive Bricolage headings.',
    colors: {
      primary: '#2563EB',
      primaryHover: '#1D4ED8',
      secondary: '#181816',
      background: '#FBF9F4',
      surface: '#EEF3FD',
      card: '#FFFFFF',
      border: '#E4DFD4',
      ink: '#181816',
      muted: '#59554E',
    },
    fonts: {
      heading: 'Bricolage Grotesque',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '14px',
      buttonRadius: '9999px',
      headerStyle: 'minimal',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'floating-dock',
    },
  },
  {
    id: 'joyful-tropic',
    layoutTemplate: 'joyful',
    layoutBadge: 'Joyful Island Layout',
    layoutSummary: 'Fresh lagoon teal, soft warm sand, dashed editorial lines & joyful pill CTAs',
    name: 'Bali Mango & Mint',
    category: 'Joyful Design',
    tagline: 'Breezy tropical palette with borderless clarity',
    description:
      'Lighthearted island-morning layout blending lagoon mint and warm sunlit ivory, zero harsh boxes, friendly rounded Outfit headlines, and playful color highlights.',
    colors: {
      primary: '#0D9488',
      primaryHover: '#0F766E',
      secondary: '#162422',
      background: '#FBFBF8',
      surface: '#E9F7F5',
      card: '#FFFFFF',
      border: '#DCECE9',
      ink: '#162422',
      muted: '#4B5E5B',
    },
    fonts: {
      heading: 'Outfit',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '14px',
      buttonRadius: '9999px',
      headerStyle: 'minimal',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'floating-dock',
    },
  },
  {
    id: 'voyager-app',
    layoutTemplate: 'voyager',
    layoutBadge: 'Mobile App UX',
    layoutSummary:
      'Personal greeting bar, pill search with filter, rounded hero banner, icon category tiles, horizontal recommendation cards & destination grid',
    name: 'Voyager Mobile App',
    category: 'Travel Marketplace',
    tagline: 'Clean native travel-app UX built for mobile discovery',
    description:
      'Sleek mobile-first travel app layout featuring a personal greeting header, pill search with quick filter, soft-scrim hero promo banner, square category icon tiles, horizontal recommended tour cards with quick-action arrows, and popular Bali destination cards.',
    colors: {
      primary: '#0F1B33',
      primaryHover: '#1D2F55',
      secondary: '#1E3A5F',
      background: '#FFFFFF',
      surface: '#F4F6FA',
      card: '#FFFFFF',
      border: '#E7ECF4',
      ink: '#0F172A',
      muted: '#64748B',
    },
    fonts: {
      heading: 'Plus Jakarta Sans',
      body: 'Plus Jakarta Sans',
    },
    shape: {
      cardRadius: '18px',
      buttonRadius: '9999px',
      headerStyle: 'minimal',
      cardElevation: 'soft-shadow',
    },
    mobileStyle: {
      navStyle: 'minimal',
    },
  },
];

export const HEADING_FONT_OPTIONS: { label: string; value: string; style: string }[] = [
  { label: 'Fraunces (Editorial Serif)', value: 'Fraunces', style: 'Serif' },
  { label: 'System Apple (SF Pro)', value: 'System Apple', style: 'Apple Sans' },
  { label: 'Plus Jakarta Sans', value: 'Plus Jakarta Sans', style: 'Modern Sans' },
  { label: 'Outfit (Clean Geometric)', value: 'Outfit', style: 'Geometric Sans' },
  { label: 'Manrope (Modern App)', value: 'Manrope', style: 'UI Sans' },
  { label: 'Urbanist (Airy Apple Feel)', value: 'Urbanist', style: 'Sleek Sans' },
  { label: 'DM Sans (Clean Neutral)', value: 'DM Sans', style: 'Neutral Sans' },
  { label: 'Bricolage Grotesque', value: 'Bricolage Grotesque', style: 'Expressive Sans' },
  { label: 'Playfair Display (Luxury Serif)', value: 'Playfair Display', style: 'Luxury Serif' },
  { label: 'Cormorant Garamond (Resort)', value: 'Cormorant Garamond', style: 'High-Fashion Serif' },
  { label: 'Lora (Warm Editorial)', value: 'Lora', style: 'Editorial Serif' },
  { label: 'Poppins (Friendly Bold)', value: 'Poppins', style: 'Rounded Sans' },
  { label: 'Sora (Modern Tech)', value: 'Sora', style: 'Modern Sans' },
  { label: 'Montserrat (Classic Display)', value: 'Montserrat', style: 'Display Sans' },
];

export const BODY_FONT_OPTIONS: { label: string; value: string; style: string }[] = [
  { label: 'Plus Jakarta Sans', value: 'Plus Jakarta Sans', style: 'Modern Sans' },
  { label: 'System Apple (SF Pro)', value: 'System Apple', style: 'Apple Sans' },
  { label: 'DM Sans', value: 'DM Sans', style: 'Neutral Sans' },
  { label: 'Manrope', value: 'Manrope', style: 'UI Sans' },
  { label: 'Urbanist', value: 'Urbanist', style: 'Sleek Sans' },
  { label: 'Outfit', value: 'Outfit', style: 'Geometric Sans' },
  { label: 'Poppins', value: 'Poppins', style: 'Friendly Sans' },
  { label: 'Public Sans', value: 'Public Sans', style: 'Clean Sans' },
  { label: 'Nunito Sans', value: 'Nunito Sans', style: 'Soft Sans' },
  { label: 'Lato', value: 'Lato', style: 'Humanist Sans' },
  { label: 'Source Serif 4', value: 'Source Serif 4', style: 'Editorial Serif' },
  { label: 'Lora', value: 'Lora', style: 'Book Serif' },
];

export const CURATED_COLOR_SWATCHES: {
  name: string;
  primary: string;
  secondary: string;
  background: string;
  surface: string;
}[] = [
  { name: 'Balitrava Amber', primary: '#B86B1E', secondary: '#163326', background: '#FAF7F2', surface: '#F3EDE2' },
  { name: 'Airbnb Coral', primary: '#FF385C', secondary: '#222222', background: '#FFFFFF', surface: '#F7F7F7' },
  { name: 'GetYourGuide Flame', primary: '#FF5533', secondary: '#1A2B49', background: '#FFFFFF', surface: '#F5F7FA' },
  { name: 'Klook Orange', primary: '#FF5B00', secondary: '#222222', background: '#F7F7F7', surface: '#FFF4EC' },
  { name: 'Cupertino Blue', primary: '#0071E3', secondary: '#1D1D1F', background: '#F5F5F7', surface: '#EFEFF2' },
  { name: 'Emerald Bali', primary: '#0E8A5F', secondary: '#122922', background: '#F7FAF9', surface: '#EAF3F0' },
  { name: 'Champagne Gold', primary: '#9C7A4C', secondary: '#231F1B', background: '#F6F3EE', surface: '#ECE6DC' },
  { name: 'Monochrome Black', primary: '#111111', secondary: '#27272A', background: '#FFFFFF', surface: '#F4F4F5' },
  { name: 'Joyful Sunrise', primary: '#F05D23', secondary: '#181816', background: '#FBF9F4', surface: '#F6EFE2' },
  { name: 'Cobalt Sparkle', primary: '#2563EB', secondary: '#181816', background: '#FBF9F4', surface: '#EEF3FD' },
  { name: 'Mango & Mint', primary: '#0D9488', secondary: '#162422', background: '#FBFBF8', surface: '#E9F7F5' },
  { name: 'Voyager Midnight', primary: '#0F1B33', secondary: '#1E3A5F', background: '#FFFFFF', surface: '#F4F6FA' },
];

export function getDesignPresetById(id?: string | null): DesignPreset {
  return DESIGN_PRESETS.find((p) => p.id === id) || DESIGN_PRESETS[0];
}

export function resolveFontStack(fontName: string | undefined, fallback: 'sans' | 'serif'): string {
  if (!fontName || fontName === 'System Apple') {
    return '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", Roboto, sans-serif';
  }
  const clean = fontName.replace(/['"]/g, '').trim();
  if (fallback === 'serif') {
    return `"${clean}", ui-serif, Georgia, serif`;
  }
  return `"${clean}", ui-sans-serif, system-ui, -apple-system, sans-serif`;
}

export function darkenHex(hex: string, percent = 12): string {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return hex;
  const r = Math.max(0, Math.round(((num >> 16) & 0xff) * (1 - percent / 100)));
  const g = Math.max(0, Math.round(((num >> 8) & 0xff) * (1 - percent / 100)));
  const b = Math.max(0, Math.round((num & 0xff) * (1 - percent / 100)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const raw = (hex || '').replace('#', '').trim();
  const normalized =
    raw.length === 3
      ? raw
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return null;
  const num = parseInt(normalized, 16);
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

function toHexRgb(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((1 << 24) + (clamp(r) << 16) + (clamp(g) << 8) + clamp(b)).toString(16).slice(1)}`;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return 21;
  const la = relativeLuminance(a[0], a[1], a[2]);
  const lb = relativeLuminance(b[0], b[1], b[2]);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Adjusts a foreground hex color (darkening on light surfaces, lightening on dark surfaces)
 * while preserving hue until it satisfies the target WCAG AA contrast ratio (default 4.6:1).
 */
export function ensureAccessibleTextColor(
  fgHex: string,
  bgHex: string,
  minRatio = 4.6
): string {
  const fg = parseHexRgb(fgHex);
  const bg = parseHexRgb(bgHex);
  if (!fg || !bg) return fgHex;

  if (getContrastRatio(fgHex, bgHex) >= minRatio) {
    return fgHex;
  }

  const bgLum = relativeLuminance(bg[0], bg[1], bg[2]);
  const isLightBg = bgLum >= 0.35;

  for (let step = 1; step <= 40; step++) {
    const factor = step / 40;
    const next = isLightBg
      ? toHexRgb(fg[0] * (1 - factor), fg[1] * (1 - factor), fg[2] * (1 - factor))
      : toHexRgb(
          fg[0] + (255 - fg[0]) * factor,
          fg[1] + (255 - fg[1]) * factor,
          fg[2] + (255 - fg[2]) * factor
        );
    if (getContrastRatio(next, bgHex) >= minRatio) {
      return next;
    }
  }

  return isLightBg ? '#181816' : '#FAF7F2';
}
