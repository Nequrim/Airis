// Dünne Linien-Symbole (eigene SVGs, 24er-Raster, Strich = currentColor).
import type { ReactNode, SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { groesse?: number };
const svg = (pfade: ReactNode) => function Icon({ groesse = 16, ...rest }: P) {
  return (
    <svg width={groesse} height={groesse} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>{pfade}</svg>
  );
};

export const IPlus = svg(<path d="M12 5v14M5 12h14" />);
export const ISuche = svg(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>);
export const IArtefakte = svg(<><rect x="7" y="3.5" width="13" height="13" rx="2.5" /><path d="M4 8v10a2.5 2.5 0 0 0 2.5 2.5H16" /></>);
export const IAnpassen = svg(<><rect x="3.5" y="7.5" width="17" height="12" rx="2.5" /><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5" /></>);
export const IMehr = svg(<><circle cx="5.5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="18.5" cy="12" r="1" fill="currentColor" /></>);
export const IChat = svg(<path d="M20 12.5a7.5 7.5 0 0 1-11.2 6.5L4 20l1.1-4.3A7.5 7.5 0 1 1 20 12.5Z" />);
export const ICode = svg(<path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15" />);
export const IBild = svg(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.5-4.5L6 19.5" /></>);
export const IPfote = svg(<><circle cx="7" cy="9" r="1.7" /><circle cx="12" cy="6.5" r="1.7" /><circle cx="17" cy="9" r="1.7" /><path d="M12 11.5c-3 0-5.5 3.5-5.5 5.5 0 1.6 1.4 2.5 3 2.2 1-.2 1.6-.6 2.5-.6s1.5.4 2.5.6c1.6.3 3-.6 3-2.2 0-2-2.5-5.5-5.5-5.5Z" /></>);
export const IRakete = svg(<><path d="M13.5 4.5c3.5-1 6 0 6 0s1 2.5 0 6l-6.5 6.5-6-6 6.5-6.5Z" /><path d="M7 11 4 11.5 6 8.5h4M13 17l-.5 3 3-2v-4" /><circle cx="15" cy="9" r="1.3" /></>);
export const IOrdner = svg(<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />);
export const IComputer = svg(<><rect x="3.5" y="4.5" width="17" height="11" rx="2" /><path d="M8 19.5h8M12 15.5v4" /></>);
export const IPfeilHoch = svg(<path d="M12 19V5M6 11l6-6 6 6" />);
export const IStopp = svg(<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" />);
export const IRunter = svg(<path d="m6 9 6 6 6-6" />);
export const IStift = svg(<path d="M4.5 19.5 5.5 15 15.5 5a2.1 2.1 0 0 1 3 3l-10 10-4 1.5ZM13.5 7l3 3" />);
export const IMuell = svg(<path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l1 12.5h9L17.5 7M10 11v5M14 11v5" />);
export const IKopieren = svg(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);
export const IHaken = svg(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const INeu = svg(<><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="M13.5 6.5l4 4" /></>);
export const INochmal = svg(<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.5H15" />);
export const IZahnrad = svg(<><circle cx="12" cy="12" r="3" /><path d="M12 2.5v2.5M12 19v2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M2.5 12H5M19 12h2.5M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8" /></>);
export const ISeitenleiste = svg(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15" /></>);
export const IX = svg(<path d="M6 6l12 12M18 6 6 18" />);
export const IGehirn = svg(<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.5A3 3 0 0 0 8 18a2.5 2.5 0 0 0 4 1.5V6a2.5 2.5 0 0 0-3-1.5ZM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.5A3 3 0 0 1 16 18a2.5 2.5 0 0 1-4 1.5" />);
export const IBlitz = svg(<path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />);
export const IDownload = svg(<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />);
export const IAuge = svg(<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></>);
export const IDatei = svg(<><path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5l-5-5Z" /><path d="M14 3.5v5h5" /></>);
export const IPfeilLinks = svg(<path d="m15 6-6 6 6 6" />);
export const IPfeilRechts = svg(<path d="m9 6 6 6-6 6" />);
export const ISchild = svg(<path d="M12 3.5 5 6v5.5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-2.5Z" />);
export const IUpdate = svg(<><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" /><path d="M4.5 14v4a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" /></>);
export const IKette = svg(<><rect x="3" y="9" width="9" height="6" rx="3" /><rect x="12" y="9" width="9" height="6" rx="3" /></>);
export const IVideo = svg(<><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10.5 5-3v9l-5-3" /></>);
export const IStern = svg(<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" />);
export const ISchere = svg(<><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="6.5" cy="17.5" r="2.5" /><path d="M8.6 8 20 18M8.6 16 20 6" /></>);
export const ISchloss = svg(<><rect x="5" y="11" width="14" height="9.5" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
export const IUpload = svg(<path d="M12 16V4M7 8.5 12 4l5 4.5M5 19.5h14" />);
export const IMikro = svg(<><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3M9 20.5h6" /></>);
export const ILautsprecher = svg(<><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>);
export const IWuerfel = svg(<><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9" /></>);
// Desktop-Figur (seit 0.17-Nachtrag)
export const INote = svg(<><path d="M9 18.5V6l10-2v12.5" /><circle cx="6.5" cy="18.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /></>);
export const IGamepad = svg(<><path d="M7 7.5h10a4.5 4.5 0 0 1 4.4 5.4l-.8 4a2.5 2.5 0 0 1-4.3 1.1L14 15.5h-4l-2.3 2.5a2.5 2.5 0 0 1-4.3-1.1l-.8-4A4.5 4.5 0 0 1 7 7.5Z" /><path d="M8 10.5v3M6.5 12h3" /><circle cx="15.5" cy="11" r=".8" fill="currentColor" /><circle cx="17.5" cy="13" r=".8" fill="currentColor" /></>);
export const IZurueck = svg(<><path d="M18 6v12l-9-6 9-6Z" fill="currentColor" /><path d="M6 6v12" /></>);
export const IWeiter = svg(<><path d="M6 6v12l9-6-9-6Z" fill="currentColor" /><path d="M18 6v12" /></>);
export const IAbspielen = svg(<path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor" />);
export const IPause = svg(<><rect x="7" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none" /><rect x="13.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none" /></>);
export const IWellen = svg(<path d="M4 12h1.5M7.5 9v6M11 6v12M14.5 8.5v7M18 10.5v3M20.5 12H20" />);
