// Generated from src/domain/watchdog/templates.ts by scripts/domain-runtime.mjs.
export const draftTemplates = {
  "pt-BR": {
    cancellation: ["Solicitação de cancelamento", "Olá,\n\nSolicito o cancelamento da renovação da minha assinatura de {service}. Por favor, confirmem por escrito a data em que a renovação será desativada e até quando meu acesso ficará disponível.\n\nObrigado."],
    refund: ["Solicitação de reembolso", "Olá,\n\nSolicito o reembolso da cobrança de {amount} de {service}, efetuada em {date}. Motivo: {reason}. Por favor, confirmem a análise e o prazo previsto para o estorno.\n\nObrigado."],
    dispute: ["Renovação involuntária", "Olá,\n\nA cobrança de {amount} de {service}, em {date}, decorreu de uma renovação automática que eu não pretendia efetivar. Solicito a revisão e o reembolso. Peço também a confirmação da situação da renovação futura.\n\nObrigado."],
    followUp: ["Acompanhamento de solicitação", "Olá,\n\nGostaria de acompanhar minha solicitação referente a {service}. Protocolo: {reference}. Podem informar o status e a previsão de resposta?\n\nObrigado."],
    reconsideration: ["Pedido de reconsideração", "Olá,\n\nSolicito a reconsideração da decisão sobre o reembolso de {service}. Protocolo: {reference}. Gostaria que considerassem o seguinte: {reason}. Por favor, enviem o resultado da revisão por escrito.\n\nObrigado."]
  },
  en: {
    cancellation: ["Cancellation request", "Hello,\n\nPlease cancel the automatic renewal of my {service} subscription. Please confirm in writing when renewal will be turned off and when my access will end.\n\nThank you."],
    refund: ["Refund request", "Hello,\n\nI am requesting a refund for the {amount} {service} charge on {date}. Reason: {reason}. Please confirm that the request is being reviewed and provide an estimated refund date.\n\nThank you."],
    dispute: ["Unintended renewal", "Hello,\n\nI did not intend to renew my {service} subscription. Please review the automatic renewal charge of {amount} on {date} and refund it. Please also confirm the status of future renewals.\n\nThank you."],
    followUp: ["Request follow-up", "Hello,\n\nI am following up on my {service} request, reference {reference}. Could you share its current status and when I can expect a response?\n\nThank you."],
    reconsideration: ["Reconsideration request", "Hello,\n\nPlease reconsider the refund decision for {service}, reference {reference}. I would like you to take the following into account: {reason}. Please confirm your decision in writing.\n\nThank you."]
  }
};
