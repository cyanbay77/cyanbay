import { Alert, Anchor, Badge, Button, Checkbox, Combobox, CSSVariablesResolver, Group, MantineColorsTuple, Modal, MultiSelect, SegmentedControl, Select, SimpleGrid, Stack, Table, Tabs, Tooltip, VariantColorsResolver, createTheme, defaultVariantColorsResolver, parseThemeColor } from '@mantine/core';

/** Look of the management portal. The rest of the styling is in office.css. */
const FONT = "'Inter', system-ui, sans-serif";
const HEAD = "'Space Grotesk', 'Inter', system-ui, sans-serif";

// shade 0 is the pale background, 6 the main colour, 7 its hover, 8 the darker text on the pale background
const colors: Record<string, MantineColorsTuple> = {
  teal: ['#E3F3F5', '#C9E6EA', '#9FCFD6', '#6FB5BF', '#3F97A3', '#1F8290', '#0E6E7C', '#0A4F59', '#0E4F59', '#083A42'],
  red: ['#FDECEC', '#F8DADA', '#F3C4C4', '#E79A9A', '#D66A66', '#C5443C', '#B42318', '#8A1C1C', '#8A1C1C', '#6E1515'],
  green: ['#E8F6EC', '#CFEBD7', '#A9DAB8', '#7CC594', '#4FAD70', '#2F9254', '#1C7A3E', '#1C5E33', '#1C5E33', '#144526'],
  orange: ['#FFF4E5', '#FCEBD3', '#F3D3A6', '#E5B26B', '#D18F3C', '#C2701C', '#B45309', '#8A4B08', '#7A3E06', '#5C2E04'],
  yellow: ['#FFF8E6', '#FBEBC0', '#F3D98F', '#E8C25C', '#D4A52E', '#B88A14', '#9A7008', '#7A5B00', '#7A5B00', '#5C4400'],
  grape: ['#F0EDFF', '#E0D9FF', '#C6BAFA', '#A898F2', '#8B77EA', '#7159DE', '#5B3FD1', '#4A31B0', '#4A31B0', '#3A268C'],
  blue: ['#E8F1FB', '#D0E2F6', '#A9C9EC', '#7DAEDF', '#5291CF', '#3477B6', '#1D5F99', '#174D7D', '#174D7D', '#113A5F'],
  gray: ['#F6FAFB', '#EEF3F4', '#EAF2F4', '#DCE7EA', '#C6D7DB', '#9AB0B6', '#6B8790', '#4A6670', '#2F5560', '#0F2A33'],
};
const BORDER: Record<string, string> = { red: '#F3C4C4', orange: '#F3D3A6', yellow: '#F3D98F', green: '#A9DAB8', teal: '#9FCFD6', grape: '#C6BAFA', blue: '#A9C9EC', gray: '#DCE7EA' };

const light = (c: string) => (c === 'gray' ? { bg: '#EEF3F4', hover: '#E3ECEE', text: '#4A6670' } : { bg: colors[c][0], hover: colors[c][1], text: c === 'grape' || c === 'blue' ? colors[c][6] : colors[c][8] });

const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-dimmed': '#4A6670',
    '--mantine-color-anchor': '#0E6E7C',
    '--mantine-color-error': '#B42318',
    '--mantine-color-placeholder': '#7C939A',
    '--mantine-color-default-color': '#2F5560',
    '--mantine-color-default-border': '#C6D7DB',
    '--mantine-color-default-hover': '#F6FAFB',
    '--mantine-color-disabled': '#EEF3F4',
    '--mantine-color-disabled-color': '#7C939A',
    '--mantine-color-disabled-border': '#DCE7EA',
    ...Object.fromEntries(Object.keys(colors).flatMap((c) => [
      [`--mantine-color-${c}-light`, light(c).bg], [`--mantine-color-${c}-light-hover`, light(c).hover], [`--mantine-color-${c}-light-color`, light(c).text],
      [`--mantine-color-${c}-outline`, colors[c][6]], [`--mantine-color-${c}-outline-hover`, light(c).bg],
    ])),
  },
  dark: {},
});

const variantColorResolver: VariantColorsResolver = (input) => {
  const base = defaultVariantColorsResolver(input);
  const { color, isThemeColor, shade } = parseThemeColor({ color: input.color, theme: input.theme });
  if (!isThemeColor || shade !== undefined || !colors[color]) return base;
  if (input.variant === 'outline') return { ...base, background: '#FFFFFF' };
  return base;
};

const known = (c: unknown, fallback: string) => { const k = typeof c === 'string' ? c : fallback; return colors[k] ? k : null; };

const BUTTON: Record<string, [string, string, string, string]> = { // height, padding, font size, radius
  sm: ['40px', '14px', '13px', '10px'], xs: ['34px', '12px', '12px', '8px'],
  'compact-sm': ['30px', '10px', '12px', '8px'], 'compact-xs': ['28px', '10px', '12px', '8px'],
};

const dropdown = { shadow: 'md', radius: 10 } as const;

export const theme = createTheme({
  primaryColor: 'teal',
  primaryShade: 6,
  colors,
  black: '#0F2A33',
  fontFamily: FONT,
  fontSizes: { xs: '12px', sm: '13px', md: '14px', lg: '16px', xl: '20px' },
  lineHeights: { xs: '1.4', sm: '1.45', md: '1.45', lg: '1.45', xl: '1.4' },
  headings: { fontFamily: HEAD, fontWeight: '600', sizes: { h1: { fontSize: '24px', lineHeight: '1.25' }, h2: { fontSize: '24px', lineHeight: '1.25' }, h3: { fontSize: '18px', lineHeight: '1.3' } } },
  radius: { xs: '4px', sm: '8px', md: '8px', lg: '14px', xl: '999px' },
  defaultRadius: 'md',
  spacing: { xs: '8px', sm: '10px', md: '12px', lg: '16px', xl: '24px' },
  shadows: { md: '0 10px 24px rgba(15, 42, 51, 0.18)', xl: '0 20px 50px rgba(15, 42, 51, 0.3)' },
  cursorType: 'pointer',
  variantColorResolver,
  components: {
    Stack: Stack.extend({ defaultProps: { gap: 14 } }),
    Group: Group.extend({ defaultProps: { gap: 10 } }),
    SimpleGrid: SimpleGrid.extend({ defaultProps: { spacing: 12 } }),
    Anchor: Anchor.extend({ defaultProps: { underline: 'always' } }),
    Button: Button.extend({
      vars: (t, p) => {
        const [h, x, fz, r] = BUTTON[p.size ?? 'sm'] ?? BUTTON.sm;
        const c = known(p.color, t.primaryColor);
        const tinted = p.variant === 'light' && c ? { '--button-bd': `1px solid ${BORDER[c]}`, '--button-color': colors[c][6] } : {};
        return { root: { '--button-height': h, '--button-padding-x': x, '--button-fz': fz, '--button-radius': r, ...tinted } };
      },
    }),
    Badge: Badge.extend({
      defaultProps: { tt: 'none', radius: 'xl' },
      vars: () => ({ root: { '--badge-height': '22px', '--badge-fz': '12px', '--badge-padding-x': '9px' } }),
    }),
    Alert: Alert.extend({
      defaultProps: { radius: 12 },
      vars: (t, p) => { const c = known(p.color, t.primaryColor); return { root: c ? { '--alert-bd': `1px solid ${BORDER[c]}` } : {} }; },
    }),
    Table: Table.extend({ defaultProps: { verticalSpacing: 9, horizontalSpacing: 12, borderColor: '#EEF3F4', highlightOnHoverColor: '#F6FAFB' } }),
    Tabs: Tabs.extend({ defaultProps: { variant: 'pills' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { withItemsBorders: false, transitionDuration: 0 } }),
    Checkbox: Checkbox.extend({ defaultProps: { radius: 4 } }),
    Select: Select.extend({ defaultProps: { comboboxProps: dropdown } }),
    MultiSelect: MultiSelect.extend({ defaultProps: { comboboxProps: dropdown } }),
    Combobox: Combobox.extend({ defaultProps: dropdown }),
    Tooltip: Tooltip.extend({ defaultProps: { color: '#0F2A33', fz: 12 } }),
    Modal: Modal.extend({ defaultProps: { radius: 16, padding: 18, shadow: 'xl', yOffset: 24, overlayProps: { backgroundOpacity: 0.45, color: '#0F2A33' } } }),
  },
});

export { cssVariablesResolver };
