// 앱에 고정으로 들어가는 사진 목록.
// src: 'own' = 직접 찍은 사진, 'pdf' = 시험범위 PDF 사진 (직접 찍은 사진이 없을 때만 사용)
// uid: 기기에서 등록했던 사진의 id (앱에 반영된 뒤 기기 쪽 사진과 중복 표시되지 않도록)
window.BUILTIN_PHOTOS = {
  '선태': {
    herb: [
      { file: 'photos/seontae_herb_pdf1.jpg', src: 'pdf' },
      { file: 'photos/seontae_herb_pdf2.jpg', src: 'pdf' },
      { file: 'photos/seontae_herb_pdf3.jpg', src: 'pdf' },
    ],
    plant: [{ file: 'photos/seontae_origin_pdf1.jpg', label: '말매미', src: 'pdf' }],
  },
  '오초사': {
    herb: [{ file: 'photos/ochosa_herb_pdf1.jpg', src: 'pdf' }],
    plant: [{ file: 'photos/ochosa_origin_pdf1.jpg', label: '오초사', src: 'pdf' }],
  },
};
