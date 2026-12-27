'use strict';
// O domínio que os módulos importam (ARQUITETURA.md, seção 5). Só junta os arquivos de crm/dominio.
module.exports = {
  ...require('./dominio/base'),
  ...require('./dominio/vez'),
  ...require('./dominio/servicos'),
  ...require('./dominio/casos'),
  ...require('./dominio/operacoes'),
  ...require('./dominio/portal'),
  ...require('./dominio/recusas'),
  ...require('./dominio/tarefas'),
  ...require('./dominio/contrato'),
};
