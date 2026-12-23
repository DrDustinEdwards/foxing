import { routerRenderLink } from "capsomer/react/link";
import { Pagination, type PaginationProps } from "capsomer/react/pagination";

export function Pager(props: Omit<PaginationProps, "form" | "renderLink">) {
  return <Pagination {...props} form="steps" renderLink={routerRenderLink} />;
}
