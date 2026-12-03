import { Outlet } from "react-router-dom";
import { useCheckoutBranding } from "@/hooks/useCheckoutBranding";

export function CheckoutLayout() {
    const { name, footerText } = useCheckoutBranding();

    return (
        <div
            className="min-h-screen flex flex-col"
            style={{ backgroundColor: 'var(--checkout-bg, hsl(var(--background)))' }}
        >
            {/* Sem barra superior: o selo "Ambiente Seguro" já aparece abaixo
                do botão de pagar (OrderSummary e Checkout), e a logo/nome do
                produto estão no corpo do checkout. Manter só o rodapé. */}

            {/* Conteúdo Central */}
            <main className="flex-1 container max-w-5xl mx-auto px-4 py-6">
                <Outlet />
            </main>

            {/* Footer Minimalista — os links legais ficam abaixo do botão de
                pagar (no corpo do checkout); repeti-los aqui é redundante. */}
            <footer className="bg-card border-t py-6 text-center text-sm text-muted-foreground">
                <p>{footerText || `© ${new Date().getFullYear()} ${name}. Todos os direitos reservados.`}</p>
            </footer>
        </div>
    );
}
