const yesNo = ["Sí", "No"];

const introduction = [
  "Este formulario tiene como objetivo recopilar información relevante sobre tu estado de salud y dejar constancia de que conoces y aceptas las condiciones del procedimiento de tatuaje.",
  "La información entregada será utilizada para evaluar y gestionar el procedimiento, procurando resguardar tu seguridad y bienestar."
];

const sections = [
  {
    id: "procedure",
    title: "1. Antecedentes del procedimiento",
    questions: [
      { id: "q1", text: "¿Es tu primer tatuaje?", options: yesNo },
      { id: "q2", text: "¿Has presentado anteriormente alguna reacción o complicación durante o después de realizarte un tatuaje?", options: yesNo, detailWhen: "Sí", detailLabel: "Si respondiste sí, indica cuál.", detailRequired: true },
      { id: "q3", text: "¿Tienes actualmente tatuajes, cicatrices, heridas o algún tratamiento reciente en la zona donde se realizará el procedimiento?", options: yesNo, detailWhen: "Sí", detailLabel: "Si respondiste sí, indica cuál.", detailRequired: true }
    ]
  },
  {
    id: "health",
    title: "2. Antecedentes de salud",
    questions: [
      { id: "q4", text: "¿Presentas alergias conocidas?", options: yesNo, detailWhen: "Sí", detailLabel: "Si respondiste sí, indica cuáles.", detailRequired: true },
      { id: "q5", text: "¿Tienes sensibilidad o alergia conocida a alguno de los siguientes elementos?", multiple: true, options: ["Tintas o pigmentos", "Látex", "Adhesivos", "Antisépticos", "Jabones o productos de limpieza", "Ninguno de los anteriores", "Otro"], exclusive: "Ninguno de los anteriores", detailWhen: "Otro", detailLabel: "Otro (opcional)" },
      { id: "q6", text: "¿Presentas o has sido diagnosticado/a con alguna de las siguientes condiciones?", multiple: true, options: ["Diabetes", "Enfermedades cardiovasculares", "Enfermedades autoinmunes o inmunológicas", "Enfermedades dermatológicas", "Problemas de coagulación", "Tendencia a desarrollar queloides o cicatrices anormales", "Ninguna de las anteriores", "Otra condición relevante"], exclusive: "Ninguna de las anteriores", detailWhen: "Otra condición relevante", detailLabel: "Otra condición relevante (opcional)" },
      { id: "q7", text: "¿Consumes medicamentos que puedan afectar la coagulación, cicatrización o respuesta inmunológica?", options: yesNo, detailWhen: "Sí", detailLabel: "Si respondiste sí, indica cuáles.", detailRequired: true },
      { id: "q8", text: "¿Presentas actualmente heridas, irritación, inflamación o alguna infección en la zona donde se realizará el tatuaje?", options: yesNo },
      { id: "q9", text: "¿Has presentado fiebre o algún problema de salud recientemente?", options: yesNo },
      { id: "q10", text: "¿Estás embarazada o en período de lactancia?", options: ["Sí", "No", "No corresponde"] },
      { id: "q11", text: "¿Existe algún otro antecedente de salud que consideres importante informar antes del procedimiento?", options: yesNo, detailWhen: "Sí", detailLabel: "Si respondiste sí, indica cuál.", detailRequired: true }
    ]
  },
  {
    id: "habits",
    title: "3. Hábitos y condiciones previas al procedimiento",
    questions: [
      { id: "q12", text: "¿Consumes tabaco?", options: yesNo },
      { id: "q13", text: "¿Has consumido alcohol durante las últimas 24 horas?", options: yesNo },
      { id: "q14", text: "¿Has consumido alguna sustancia o medicamento que pueda afectar tu capacidad para decidir o consentir durante las últimas 24 horas?", options: yesNo },
      { id: "q15", text: "¿Has tenido exposición solar intensa o quemaduras recientes en la zona que se tatuará?", options: yesNo },
      { id: "q16", text: "¿Te has realizado recientemente algún procedimiento estético o dermatológico en la zona?", options: yesNo, detailWhen: "Sí", detailLabel: "Si respondiste sí, indica cuál.", detailRequired: true }
    ]
  }
];

const consentSections = [
  {
    title: "4. Información sobre riesgos y cuidados",
    text: `Declaro que he sido informado/a de que un procedimiento de tatuaje puede presentar riesgos y efectos secundarios, entre ellos:

• Reacciones alérgicas o sensibilidad a pigmentos y productos utilizados.
• Irritación, inflamación o molestias en la zona.
• Riesgo de infección si no se mantienen los cuidados adecuados.
• Alteraciones en la cicatrización o formación de cicatrices.
• Variaciones en la apariencia, intensidad o retención del pigmento durante la cicatrización.

Comprendo que la cicatrización puede variar de una persona a otra y que es importante seguir todas las indicaciones de cuidado entregadas por el tatuador.`
  },
  {
    title: "5. Declaración del cliente",
    text: `Declaro que:

• La información entregada en este formulario es verdadera y completa.
• He informado cualquier antecedente de salud que pueda ser relevante para el procedimiento.
• Me comprometo a comunicar cualquier cambio en mi estado de salud antes de realizar el tatuaje.
• He tenido la oportunidad de realizar preguntas y aclarar mis dudas.
• Me comprometo a seguir las instrucciones de cuidado posteriores al procedimiento.
• Comprendo que el tatuador podrá postergar o rechazar el procedimiento si identifica condiciones que puedan comprometer mi seguridad.`
  },
  {
    title: "6. Responsabilidad compartida durante la cicatrización",
    text: `Entiendo y acepto que el proceso de cicatrización del tatuaje requiere una responsabilidad compartida entre el tatuador y el cliente.

Como referencia, esta responsabilidad se distribuye de la siguiente manera:

50% corresponde al tatuador:
• Realizar correctamente el procedimiento.
• Aplicar las técnicas de trabajo e higiene correspondientes.
• Utilizar materiales y procedimientos adecuados.
• Entregar instrucciones claras para el cuidado posterior.

50% corresponde al cliente:
• Cumplir las indicaciones de cuidado entregadas.
• Mantener una higiene adecuada.
• Evitar acciones que puedan perjudicar la cicatrización.
• Comunicar oportunamente cualquier situación anormal durante el proceso.

Comprendo que el resultado final y la cicatrización también pueden verse influenciados por las características individuales de mi piel, mi organismo y otros factores personales.`
  },
  {
    title: "7. Consentimiento y aceptación de condiciones",
    text: `Declaro que he leído y comprendido la información presentada en este formulario, que he podido resolver mis dudas y que acepto voluntariamente realizarme el procedimiento de tatuaje bajo las condiciones informadas.

Confirmo expresamente que:
• Entiendo los riesgos asociados al procedimiento.
• Acepto las recomendaciones e indicaciones entregadas por Tattoo Bloom.
• Comprendo y acepto la responsabilidad compartida durante el proceso de cicatrización.
• Me comprometo a cumplir los cuidados posteriores indicados por el tatuador.
• Autorizo la realización del procedimiento de tatuaje, siempre que no existan condiciones que lo contraindiquen.`
  }
];

const privacySection = {
  title: "8. Tratamiento de datos personales",
  text: `Autorizo a Tattoo Bloom a recopilar y tratar mis datos personales y antecedentes de salud proporcionados en este formulario, exclusivamente para evaluar, gestionar y documentar el procedimiento de tatuaje, mantener el registro del consentimiento y realizar el seguimiento correspondiente.

Comprendo que esta información será tratada de manera confidencial y con acceso restringido.`
};

const consentAcceptance = "He leído, comprendido y acepto las condiciones, declaraciones y responsabilidades descritas en este consentimiento informado.";
const privacyAcceptance = "Autorizo el tratamiento de mis datos personales y antecedentes de salud para los fines anteriormente señalados.";
const registrationText = `Los siguientes datos serán registrados automáticamente por el sistema:

• Nombre del cliente: obtenido desde su ficha de registro.
• Fecha y hora de aceptación.
• Identificador del cliente.
• Versión del consentimiento.
• Respuestas entregadas en el formulario.
• Confirmación electrónica de aceptación.

TATTOO BLOOM

Gracias por tu confianza. Tu seguridad y cuidado son parte fundamental de nuestro trabajo.`;

module.exports = { introduction, sections, consentSections, privacySection, consentAcceptance, privacyAcceptance, registrationText };
