/** Ajustes del sitio que no son datos de restaurantes. */
export const CONFIG = {
  /**
   * Clave de Web3Forms (web3forms.com) para el formulario de correcciones (/correcciones/).
   * Los mensajes llegan por correo sin que la dirección aparezca en la web. La clave es pública
   * por diseño: va en el HTML y solo sirve para enviar mensajes. Con `null`, el formulario y los
   * enlaces «¿Algo está mal?» no aparecen.
   */
  web3formsClave: '3b96ba84-9e44-48a0-952c-b17bf3646781' as string | null,

  /** Meses tras los que la ficha avisa de que los datos pueden haber cambiado. */
  mesesParaRevisar: 6,
};
