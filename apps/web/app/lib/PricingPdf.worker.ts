// The document Worker renders the download button. Only a browser handles its click.
export const createPricingPdf: typeof import('./PricingPdf').createPricingPdf = () => {
  throw new Error('Pricing PDF downloads require a browser.');
};
