import type { ReactNode } from "react";
import { Modal, type ModalProps } from "./Modal";
import { Heading, Text } from "./Text";
import { cx } from "./cx";
import "./illustratedModal.css";

type IllustratedProps = Omit<ModalProps, "size" | "paddingSize" | "title" | "subtitle"> & {
  title: string;
  subtitle: ReactNode;
  graphic: ReactNode;
};

export function IllustratedModal({ title, subtitle, graphic, className, children, ...props }: IllustratedProps) {
  return <Modal aria-label={title} size="medium" paddingSize="lg" className={cx("illustratedModal", className)} {...props}>
    <header className="illustratedModalHeader">
      {graphic && <div className="illustratedModalGraphic"><div className="illustratedModalGraphicContainer"><div className="illustratedModalImage">
        {typeof graphic === "string" ? <img alt="" draggable={false} src={graphic} /> : graphic}
      </div></div></div>}
      <Heading variant="heading-xl/semibold">{title}</Heading>
      <Text variant="body-md/normal" color="text-subtle">{subtitle}</Text>
    </header>
    {children}
  </Modal>;
}
