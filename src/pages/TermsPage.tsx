import { useEffect } from 'react';

export default function TermsPage() {
  useEffect(() => {
    window.location.replace('/terms.html');
  }, []);

  return (
    <p className="p-8 text-sm text-gray-500">
      Opening the <a className="underline" href="/terms.html">Terms of Service</a>…
    </p>
  );
}
