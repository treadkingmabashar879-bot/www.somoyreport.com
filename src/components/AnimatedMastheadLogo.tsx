interface AnimatedMastheadLogoProps {
  logoUrl: string;
  brandName: string;
  isDefaultBrandLogo: boolean;
}

export function AnimatedMastheadLogo({
  logoUrl,
  brandName,
  isDefaultBrandLogo,
}: AnimatedMastheadLogoProps) {
  if (!isDefaultBrandLogo) {
    return (
      <img
        src={logoUrl}
        alt={brandName}
        referrerPolicy="no-referrer"
        className="h-20 sm:h-24 md:h-28 w-auto max-w-[265px] sm:max-w-[330px] md:max-w-[380px] object-contain mx-auto"
      />
    );
  }

  return (
    <div
      className="relative w-[300px] sm:w-[375px] md:w-[335px] lg:w-[440px] xl:w-[475px] aspect-[2123/741] overflow-visible select-none mx-auto bg-white"
      aria-label={`${brandName} - সত্যের পথে, সময়ের সাথে`}
    >
      {/* Top Emblem + Title (Globe, সময় রিপোর্ট, SOMOY REPORT bar, Pen Nib) */}
      <img
        src={logoUrl}
        alt={brandName}
        referrerPolicy="no-referrer"
        className="logo-masthead-main absolute inset-0 w-full h-full object-contain pointer-events-none"
      />

      {/* Replaced Custom Tagline Slot (positioned cleanly between SOMOY REPORT bar and bottom red/green swoosh) */}
      <div className="logo-masthead-tagline absolute left-[15%] right-[15%] top-[78.2%] h-[13%] bg-white z-10 flex items-center justify-center gap-2 sm:gap-3 pointer-events-none">
        <span
          aria-hidden="true"
          className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[#0B1B36]/80 to-[#0B1B36]"
        />
        <span className="font-semibold text-[#0B1B36] whitespace-nowrap leading-none tracking-tight text-[11.5px] sm:text-[14px] md:text-[12.5px] lg:text-[16px] xl:text-[17px]">
          সত্যের পথে, সময়ের সাথে
        </span>
        <span
          aria-hidden="true"
          className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[#0B1B36]/80 to-[#0B1B36]"
        />
      </div>

      {/* Bottom Red & Green Signature Swoosh */}
      <img
        src={logoUrl}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="logo-masthead-swoosh absolute inset-0 w-full h-full object-contain z-20 pointer-events-none"
      />
    </div>
  );
}
