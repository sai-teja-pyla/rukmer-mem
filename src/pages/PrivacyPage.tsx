import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const LEGAL_HTML: Record<string, string> = {
  '/privacy': '/privacy.html',
  '/support': '/support.html',
};

export default function PrivacyPage() {
  const { pathname } = useLocation();
  const target = LEGAL_HTML[pathname] || '/privacy.html';

  useEffect(() => {
    window.location.replace(target);
  }, [target]);

  return (
    <p className="p-8 text-sm text-gray-500">
      Opening the <a className="underline" href={target}>legal page</a>…
    </p>
  );
}
