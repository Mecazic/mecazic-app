// Téléphone, debout ou couché : même mesure que la variante « phone: » de globals.css
export const isPhone = () => typeof window !== 'undefined'
    && window.matchMedia('(max-width: 639.98px), (max-height: 480px) and (max-width: 1023.98px)').matches;
