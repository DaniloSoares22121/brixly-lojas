import { Card, EmptyState } from '@/components/ui'
import { IconStore } from '@/components/icons'

export default function NoStore() {
  return (
    <Card className="subir">
      <EmptyState icon={<IconStore className="size-6" />} title="Você ainda não tem uma loja"
        text="Assim que a equipe Brixly criar a sua loja, ela aparece aqui com produtos, pedidos e relatórios. Fale com o suporte se estiver demorando." />
    </Card>
  )
}
