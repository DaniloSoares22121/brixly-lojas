# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Primary (página de vendas):** revendedor e dropshipper brasileiro, muitas vezes iniciante, que vende ou quer vender produtos do fornecedor Drop System no Mercado Livre e na Shopee.
  - Hoje ele copia cada pedido do marketplace para o Drop System na mão e vive conferindo o celular.
  - O trabalho dele é vender mais sem virar digitador de pedido.
- **Lojista (painel):** a mesma pessoa, operando o dia a dia: catálogo, pedidos e loja própria.
- **Superadmin:** o dono da plataforma (Danilo). Gerencia clientes, cobrança e o conteúdo da página de vendas.

## Product Purpose
O Brixly liga o Drop System ao Mercado Livre, à Shopee e ao WhatsApp:
- O pedido que sai no marketplace vai sozinho para o Drop System.
- O vendedor recebe o aviso no WhatsApp.

Como bônus, o vendedor ganha uma loja virtual própria, integrada ao mesmo fornecedor.

Sucesso: o vendedor entende em segundos que não precisa mais repassar pedido à mão e assina.

## Positioning
Pedido do marketplace → Drop System, automático, com aviso no WhatsApp. É a ponte específica com o Drop System, e não um ERP genérico.

## Operating Context
- O vendedor opera pelo celular, entre outras tarefas. O WhatsApp é onde ele de fato olha.
- As integrações com Mercado Livre, Shopee e WhatsApp existem em outro sistema do Danilo, não neste repositório. Este repositório tem a loja própria, o painel e o admin.

## Capabilities and Constraints
- Neste código existem:
  - loja virtual própria com catálogo sincronizado do Drop System
  - checkout com Mercado Pago, InfinitePay e Asaas
  - painel do lojista, com SEO e gerador de fotos com estampa
  - admin do superadmin, com cobrança via Asaas
- Página de vendas: todo o conteúdo comercial é configurado pelo superadmin:
  - destino do botão principal, preço e plano
  - vídeo do VSL e depoimentos
  - números de clientes e SEO
- Sem um valor configurado, a seção correspondente não aparece.

## Brand Commitments
- Nome: **Brixly**.
- Fala em português do Brasil, direta e simples.
- Não pode parecer feito por IA.

## Evidence on Hand
Nenhuma prova real ainda: sem preço, sem vídeo, sem depoimentos, sem números de clientes. Nunca inventar esses dados; eles entram pelo painel do superadmin.

## Product Principles
1. Entendimento em segundos: um fluxo só (vendeu → caiu no Drop System → avisou no WhatsApp).
2. Vender a facilidade, não a tecnologia.
3. Nada de prova inventada; o que não foi configurado não aparece.
4. O dono edita tudo sem programador.
