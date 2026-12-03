import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";

import { ProductIntro } from "@/components/mission-control/product-intro";
import { Button } from "@/components/ui/button";
import { setIntroSeen } from "@/lib/onboardflow.functions";

/** Settings: "Show the introduction again" (it is marked seen again at the end; Start only goes Home). */
export function IntroAgain() {
  const seen = useServerFn(setIntroSeen);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    void seen({ data: { seen: true } }).catch(() => undefined);
  };
  return (
    <>
      <Button
        variant="outline"
        className="min-h-11"
        onClick={() => {
          setOpen(true);
          void seen({ data: { seen: false } }).catch(() => undefined);
        }}
      >
        Show the introduction again
      </Button>
      <ProductIntro
        open={open}
        onClose={close}
        onStart={() => {
          close();
          void navigate({ to: "/dashboard" });
        }}
      />
    </>
  );
}
