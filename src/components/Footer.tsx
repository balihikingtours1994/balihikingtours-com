import { Instagram, Facebook, Twitter, Mail, Phone, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSettings, defaultCompanyProfile } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import {
  DEFAULT_FOOTER_COLUMNS,
  isExternalMenuUrl,
  sanitizeMenuUrl,
} from '../lib/menuDefaults';
import { cn } from '../lib/utils';
import { safeHttpUrl } from '../lib/htmlSanitizer';

export default function Footer() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const cp = settings?.companyProfile || defaultCompanyProfile;
  const footerColumns =
    settings?.menuConfig?.useCustomFooter && settings.menuConfig.footerColumns?.length > 0
      ? settings.menuConfig.footerColumns
      : DEFAULT_FOOTER_COLUMNS;

  const colGridClass =
    footerColumns.length === 1
      ? 'grid-cols-1'
      : footerColumns.length === 2
      ? 'grid-cols-2'
      : footerColumns.length === 4
      ? 'grid-cols-2 sm:grid-cols-4'
      : 'grid-cols-2 sm:grid-cols-3';

  return (
    <footer className="bg-[#163326] text-[#DCE3DD] pt-14 pb-24 md:pb-14 border-t border-white/10">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-white/15">
          {/* Brand Column */}
          <div className="md:col-span-4 space-y-4">
            <Link to="/" className="inline-block text-2xl font-bold font-serif text-[#FAF7F2]">
              {siteName}
            </Link>
            <p className="text-sm text-[#C7D3CA] leading-relaxed max-w-sm">
              {cp.shortBio}
            </p>
            <div className="space-y-2 pt-2 text-xs text-[#C7D3CA]">
              {settings?.officeAddress && (
                <p className="flex items-start gap-2">
                  <MapPin className="h-4 w-4 text-[#E6B87A] shrink-0 mt-0.5" />
                  <span>{settings.officeAddress}</span>
                </p>
              )}
              {settings?.supportEmail && (
                <p className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[#E6B87A] shrink-0" />
                  <a href={`mailto:${settings.supportEmail}`} className="hover:text-white transition-colors">
                    {settings.supportEmail}
                  </a>
                </p>
              )}
              {settings?.supportPhone && (
                <p className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-[#E6B87A] shrink-0" />
                  <a href={`tel:${settings.supportPhone}`} className="hover:text-white transition-colors">
                    {settings.supportPhone}
                  </a>
                </p>
              )}
            </div>
          </div>

          {/* Footer Navigation Menus */}
          <div className={cn('md:col-span-8 grid gap-x-6 gap-y-8', colGridClass)}>
            {footerColumns.map((column, colIdx) => {
              const isOddLastOnMobile =
                footerColumns.length === 3 && colIdx === footerColumns.length - 1;
              return (
                <div
                  key={column.id}
                  className={cn('space-y-3.5', isOddLastOnMobile && 'col-span-2 sm:col-span-1')}
                >
                  <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-[#E6B87A]">
                    {column.title}
                  </h3>
                  <ul
                    className={cn(
                      'text-sm',
                      isOddLastOnMobile
                        ? 'grid grid-cols-2 sm:grid-cols-1 gap-x-6 gap-y-2.5'
                        : 'space-y-2.5'
                    )}
                  >
                    {column.links.map((link) => {
                      const safeUrl = sanitizeMenuUrl(link.url);
                      const external = isExternalMenuUrl(safeUrl) || Boolean(link.openInNewTab);
                      return (
                        <li key={link.id}>
                          {external ? (
                            <a
                              href={safeUrl}
                              target={link.openInNewTab ? '_blank' : undefined}
                              rel={link.openInNewTab ? 'noopener noreferrer' : undefined}
                              className="hover:text-white transition-colors"
                            >
                              {link.label}
                            </a>
                          ) : (
                            <Link to={safeUrl} className="hover:text-white transition-colors">
                              {link.label}
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Legal Line */}
        <div className="pt-8 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-[#AFC0B3]">
          <div className="text-center sm:text-left">
            <span className="font-semibold text-[#FAF7F2]">
              © {new Date().getFullYear()} {siteName}
            </span>
            {cp.legalName ? <span className="ml-2">· {cp.legalName}</span> : null}
          </div>

          <div className="flex items-center gap-4">
            {safeHttpUrl(settings?.instagramUrl) && (
              <a
                href={safeHttpUrl(settings?.instagramUrl)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="text-[#C7D3CA] hover:text-[#E6B87A] transition-colors"
              >
                <Instagram className="h-4 w-4" />
              </a>
            )}
            {safeHttpUrl(settings?.facebookUrl) && (
              <a
                href={safeHttpUrl(settings?.facebookUrl)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="text-[#C7D3CA] hover:text-[#E6B87A] transition-colors"
              >
                <Facebook className="h-4 w-4" />
              </a>
            )}
            {safeHttpUrl(settings?.twitterUrl) && (
              <a
                href={safeHttpUrl(settings?.twitterUrl)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Twitter"
                className="text-[#C7D3CA] hover:text-[#E6B87A] transition-colors"
              >
                <Twitter className="h-4 w-4" />
              </a>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
