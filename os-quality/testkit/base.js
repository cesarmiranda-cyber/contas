'use strict';
const usuarios = [{ id: 1, name: 'Edmilson', active: true }, { id: 7, name: 'Matheus', active: true }, { id: 8, name: 'Jeferson', active: true }, { id: 9, name: 'Atendente', lastName: 'Teste', active: true }];
const contatos = [{ id: 11, name: 'João', lastName: 'Exemplo', phone: '+5562999990001', email: 'joao@exemplo.com' }, { id: 12, name: 'Maria', lastName: 'Modelo', phone: '+5562999990002' }, { id: 13, name: 'CARLOS FROTA', phone: '+5562988887777', companyId: 21, companyIds: [21] }];
const empresas = [{ id: 21, title: 'Transportadora Exemplo Ltda', phone: '+556233330001', email: 'frota@exemplo.com', ufCrm_101: '12.345.678/0001-90', ufCrm_102: 1310100, ufCrm_103: 'Av. Modelo', ufCrm_104: '500', ufCrm_105: 'Centro', ufCrm_106: 'Goiânia', ufCrm_107: 2 }, { id: 22, title: 'Quality Diesel (nossa)', isMyCompany: true, phone: '+556233330009' }];
const produtos = [{ id: 31, name: 'Bico injetor Hilux 2.8 (novo)', price: 1890, code: '0445110682' }, { id: 32, name: 'Kit reparo bico common rail', price: 145.9, code: 'F00RJ02056' }];
module.exports = () => structuredClone({ usuarios, contatos, empresas, produtos });
